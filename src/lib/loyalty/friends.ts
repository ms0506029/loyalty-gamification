/**
 * 好友系統服務 — 雙向互加(需同意)
 * 用 referralCode 當「好友碼」查詢對象(僅查詢,不觸發 referral 獎勵)。
 */
import configPromise from '@payload-config'
import { getPayload } from 'payload'

function relId(v: unknown): string {
  if (v && typeof v === 'object' && 'id' in v) return String((v as { id: unknown }).id)
  return String(v)
}

/** 取得已接受好友的 user id 陣列 */
export async function getFriendIds(userId: string): Promise<string[]> {
  const payload = await getPayload({ config: configPromise })
  const res = await payload.find({
    collection: 'friendships',
    where: {
      and: [
        { status: { equals: 'accepted' } },
        { or: [{ requester: { equals: userId } }, { addressee: { equals: userId } }] },
      ],
    },
    limit: 1000,
    depth: 0,
  })
  return res.docs.map((f) => {
    const r = relId((f as { requester: unknown }).requester)
    const a = relId((f as { addressee: unknown }).addressee)
    return r === userId ? a : r
  })
}

async function findExisting(payload: Awaited<ReturnType<typeof getPayload>>, a: string, b: string) {
  const res = await payload.find({
    collection: 'friendships',
    where: {
      or: [
        { and: [{ requester: { equals: a } }, { addressee: { equals: b } }] },
        { and: [{ requester: { equals: b } }, { addressee: { equals: a } }] },
      ],
    },
    limit: 1,
    depth: 0,
  })
  return res.docs[0] ?? null
}

export async function requestFriend(
  requesterId: string,
  code: string,
): Promise<{ success: boolean; error?: string }> {
  const payload = await getPayload({ config: configPromise })
  const r = await payload.find({
    collection: 'users',
    where: { referralCode: { equals: code.trim().toUpperCase() } },
    limit: 1,
    depth: 0,
  })
  if (r.docs.length === 0) return { success: false, error: '好友碼無效' }
  const addresseeId = String(r.docs[0].id)
  if (addresseeId === requesterId) return { success: false, error: '不能加自己為好友' }

  // 對方是否允許被加(discoverable 預設 true)
  const addressee = r.docs[0] as { socialPrivacy?: { discoverable?: boolean } }
  if (addressee.socialPrivacy?.discoverable === false)
    return { success: false, error: '對方未開放加好友' }

  const existing = await findExisting(payload, requesterId, addresseeId)
  if (existing) {
    const st = (existing as { status?: string }).status
    return { success: false, error: st === 'accepted' ? '已經是好友' : '已有待處理的好友邀請' }
  }

  await payload.create({
    collection: 'friendships',
    data: { requester: requesterId, addressee: addresseeId, status: 'pending' } as never,
    overrideAccess: true,
  })
  // 用邀請碼加好友 → 同時嘗試推薦獎勵(referee=輸入碼的人;claimReferral 內含防詐:需綁 LINE、每人一次、非自己、指紋去重)。fire-and-forget,不影響加好友。
  void import('@/lib/loyalty/referral')
    .then((m) => m.claimReferral(requesterId, code))
    .catch(() => {})
  // 站內通知對方
  try {
    const { writeLoyaltyNotification } = await import('@/lib/loyalty/notify-inapp')
    await writeLoyaltyNotification(
      addresseeId,
      'mile_earned',
      '👋 新的好友邀請',
      '有人想加你為好友,前往好友頁查看。',
      '/account/friends',
    )
  } catch {
    /* ignore */
  }
  return { success: true }
}

export async function respondFriend(
  userId: string,
  friendshipId: string,
  accept: boolean,
): Promise<{ success: boolean; error?: string }> {
  const payload = await getPayload({ config: configPromise })
  const f = (await payload
    .findByID({ collection: 'friendships', id: friendshipId, depth: 0 })
    .catch(() => null)) as { addressee?: unknown; status?: string } | null
  if (!f) return { success: false, error: '邀請不存在' }
  if (relId(f.addressee) !== userId) return { success: false, error: '無權處理此邀請' }
  if (f.status !== 'pending') return { success: false, error: '此邀請已處理' }

  if (accept) {
    await payload.update({
      collection: 'friendships',
      id: friendshipId,
      data: { status: 'accepted', respondedAt: new Date().toISOString() } as never,
      overrideAccess: true,
    })
  } else {
    await payload.delete({ collection: 'friendships', id: friendshipId, overrideAccess: true })
  }
  return { success: true }
}

export async function removeFriend(
  userId: string,
  friendshipId: string,
): Promise<{ success: boolean; error?: string }> {
  const payload = await getPayload({ config: configPromise })
  const f = (await payload
    .findByID({ collection: 'friendships', id: friendshipId, depth: 0 })
    .catch(() => null)) as { requester?: unknown; addressee?: unknown } | null
  if (!f) return { success: false, error: '不存在' }
  if (relId(f.requester) !== userId && relId(f.addressee) !== userId)
    return { success: false, error: '無權限' }
  await payload.delete({ collection: 'friendships', id: friendshipId, overrideAccess: true })
  return { success: true }
}

export interface FriendBrief {
  id: string
  name: string
  avatar?: string
}

function avatarOf(v: unknown): string | undefined {
  if (!v || typeof v !== 'object') return undefined
  const a = (v as { avatar?: unknown }).avatar
  if (a && typeof a === 'object') {
    const m = a as { url?: string; sizes?: { thumbnail?: { url?: string } } }
    return m.sizes?.thumbnail?.url || m.url || undefined
  }
  return undefined
}
export async function listFriends(userId: string): Promise<{
  friends: FriendBrief[]
  pending: Array<{ friendshipId: string; from: FriendBrief }>
}> {
  const payload = await getPayload({ config: configPromise })
  const res = await payload.find({
    collection: 'friendships',
    where: {
      or: [
        { and: [{ status: { equals: 'accepted' } }, { or: [{ requester: { equals: userId } }, { addressee: { equals: userId } }] }] },
        { and: [{ status: { equals: 'pending' } }, { addressee: { equals: userId } }] },
      ],
    },
    limit: 1000,
    depth: 2, // depth 2 才能 populate 對方 user 的 avatar(media)
  })
  const friends: FriendBrief[] = []
  const pending: Array<{ friendshipId: string; from: FriendBrief }> = []
  for (const f of res.docs as Array<Record<string, unknown>>) {
    const reqObj = f.requester as { id?: string; name?: string } | string
    const addrObj = f.addressee as { id?: string; name?: string } | string
    const reqId = relId(reqObj)
    const addrId = relId(addrObj)
    if (f.status === 'accepted') {
      const other = reqId === userId ? addrObj : reqObj
      friends.push({
        id: relId(other),
        name: (typeof other === 'object' && other?.name) || '會員',
        avatar: avatarOf(other),
      })
    } else if (f.status === 'pending' && addrId === userId) {
      pending.push({
        friendshipId: String(f.id),
        from: {
          id: reqId,
          name: (typeof reqObj === 'object' && reqObj?.name) || '會員',
          avatar: avatarOf(reqObj),
        },
      })
    }
  }
  return { friends, pending }
}
