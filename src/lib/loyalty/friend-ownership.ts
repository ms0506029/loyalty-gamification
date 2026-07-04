/**
 * Steam 式社群證明 — 「好友也擁有/收藏」
 *
 * 僅顯示「已接受好友」且「該好友 opt-in 對應可見度」的資料;絕不顯示金額,只顯示擁有/收藏事實。
 * - getProductFriendsSocial:商品頁「N 位好友也有這件 / 在願望清單」
 * - getBrandFriendsSocial:品牌頁「好友也追蹤」
 * - getFriendProfile:點好友彈窗(其購買款式 + 收藏品牌)
 */
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import type { Payload } from 'payload'
import { getFriendIds } from './friends'

export interface FriendBrief {
  id: string
  name: string
  avatar?: string
}

function relId(v: unknown): string {
  if (v && typeof v === 'object' && 'id' in v) return String((v as { id: unknown }).id)
  return String(v)
}

/** 從 user 物件(depth≥1)取頭像縮圖 url */
function userAvatar(u: unknown): string | undefined {
  const a = (u as { avatar?: unknown })?.avatar
  return a && typeof a === 'object' ? mediaUrl(a) : undefined
}

/** 取出「好友中 opt-in 指定可見度」的 id→name 對照 */
async function optedFriends(
  payload: Payload,
  friendIds: string[],
  field: 'shareOwnedToFriends' | 'shareWishlistToFriends',
): Promise<Map<string, { name: string; avatar?: string }>> {
  if (friendIds.length === 0) return new Map()
  const res = await payload.find({
    collection: 'users',
    where: { and: [{ id: { in: friendIds } }, { [`socialPrivacy.${field}`]: { equals: true } }] },
    limit: 1000,
    depth: 1, // depth 1 才能 populate avatar(media)
  })
  return new Map(
    res.docs.map((u) => [
      String(u.id),
      { name: ((u as { name?: string }).name as string) || '會員', avatar: userAvatar(u) },
    ]),
  )
}

export async function getProductFriendsSocial(
  viewerId: string,
  productId: string,
): Promise<{ owners: FriendBrief[]; wishers: FriendBrief[] }> {
  const payload = await getPayload({ config: configPromise })
  const friendIds = await getFriendIds(viewerId)
  if (friendIds.length === 0) return { owners: [], wishers: [] }

  const [ownedFriends, wishFriends] = await Promise.all([
    optedFriends(payload, friendIds, 'shareOwnedToFriends'),
    optedFriends(payload, friendIds, 'shareWishlistToFriends'),
  ])

  // owners:opt-in 好友的完成訂單中含此商品
  const owners: FriendBrief[] = []
  if (ownedFriends.size > 0) {
    const orders = await payload.find({
      collection: 'orders',
      where: {
        and: [
          { customer: { in: [...ownedFriends.keys()] } },
          { status: { equals: 'completed' } },
        ],
      },
      limit: 300,
      depth: 1,
    })
    const seen = new Set<string>()
    for (const o of orders.docs as Array<Record<string, unknown>>) {
      const cid = relId(o.customer)
      if (!ownedFriends.has(cid) || seen.has(cid)) continue
      const items = (o.items as Array<{ product?: unknown }>) ?? []
      const hasProduct = items.some((it) => relId(it.product) === productId)
      if (hasProduct) {
        seen.add(cid)
        const fr = ownedFriends.get(cid)!
        owners.push({ id: cid, name: fr.name, avatar: fr.avatar })
      }
    }
  }

  // wishers:opt-in 好友的願望清單含此商品
  const wishers: FriendBrief[] = []
  if (wishFriends.size > 0) {
    const wl = await payload.find({
      collection: 'wishlist',
      where: {
        and: [{ customer: { in: [...wishFriends.keys()] } }, { product: { equals: productId } }],
      },
      limit: 100,
      depth: 0,
    })
    const seen = new Set<string>()
    for (const w of wl.docs as Array<Record<string, unknown>>) {
      const cid = relId(w.customer)
      if (wishFriends.has(cid) && !seen.has(cid)) {
        seen.add(cid)
        const fr = wishFriends.get(cid)!
        wishers.push({ id: cid, name: fr.name, avatar: fr.avatar })
      }
    }
  }

  return { owners, wishers }
}

export interface OwnedItem {
  id: string
  slug: string
  title: string
  color?: string
  size?: string
  image?: string
  brandSlug?: string
}
export interface FriendProfile {
  name: string
  level: string | null
  currentMile: number
  highestMile: number
  badgeCount: number
  avatar?: string
  owned: OwnedItem[]
  wishlist: { id: string; slug: string; title: string; image?: string }[]
  brands: { id: string; slug: string; name: string }[]
  canView: boolean
}

/** 從 Media 取縮圖 URL(本站尺寸為 thumbnail/card/hero,無 square) */
function mediaUrl(m: unknown): string | undefined {
  if (!m || typeof m !== 'object') return undefined
  const media = m as { url?: string; sizes?: Record<string, { url?: string }> }
  // 用 || 而非 ??:某些尺寸 url 是空字串("")必須 fallthrough 到真正的 url
  return (
    media.sizes?.card?.url ||
    media.sizes?.thumbnail?.url ||
    media.sizes?.hero?.url ||
    media.sizes?.square?.url ||
    media.url ||
    undefined
  )
}

/** 從 variant.options 分出顏色/尺寸(顏色回傳 option id,供 gallery 用 id 精準比對) */
function classifyVariant(variant: unknown): { color?: string; colorId?: string; size?: string } {
  const opts = (variant as { options?: Array<Record<string, unknown>> })?.options ?? []
  let color: string | undefined
  let colorId: string | undefined
  let size: string | undefined
  for (const o of opts) {
    const vt = o.variantType
    const tname = (vt && typeof vt === 'object' ? String((vt as { name?: string }).name ?? '') : '').toLowerCase()
    const isColor = /color|colour|顏色|カラー|色/.test(tname)
    const label = String((o as { label?: string }).label ?? '')
    if (isColor) {
      color = label
      colorId = relId(o.id ?? o)
    } else if (!size) {
      size = label
    }
  }
  return { color, colorId, size }
}

/** 依顏色 option id 取商品縮圖(對不到就回第一張 gallery 圖) */
function imageForColor(product: unknown, colorId?: string): string | undefined {
  const gallery = (product as { gallery?: Array<{ image?: unknown; variantOption?: unknown }> })?.gallery ?? []
  if (colorId) {
    const hit = gallery.find((g) => g.variantOption && relId(g.variantOption) === colorId)
    if (hit) return mediaUrl(hit.image)
  }
  return mediaUrl(gallery[0]?.image)
}

/** 好友檔案彈窗:好友身份(等級/哩程/徽章)+ 購買款式 + 願望清單 + 收藏品牌 */
export async function getFriendProfile(viewerId: string, friendId: string): Promise<FriendProfile> {
  const payload = await getPayload({ config: configPromise })
  const friendIds = await getFriendIds(viewerId)
  const empty: FriendProfile = {
    name: '會員',
    level: null,
    currentMile: 0,
    highestMile: 0,
    badgeCount: 0,
    owned: [],
    wishlist: [],
    brands: [],
    canView: false,
  }
  if (!friendIds.includes(friendId)) return empty

  const friend = (await payload
    .findByID({ collection: 'users', id: friendId, depth: 1 })
    .catch(() => null)) as
    | {
        name?: string
        currentMile?: number
        highestMile?: number
        memberLevel?: { name?: string } | string
        avatar?: unknown
        socialPrivacy?: { shareOwnedToFriends?: boolean; shareWishlistToFriends?: boolean }
      }
    | null
  if (!friend) return empty
  const name = friend.name || '會員'
  const ml = friend.memberLevel
  const level = ml && typeof ml === 'object' ? ml.name ?? null : null
  const shareOwned = friend.socialPrivacy?.shareOwnedToFriends === true
  const shareWish = friend.socialPrivacy?.shareWishlistToFriends === true

  // 徽章數(身份,好友皆可見)
  const badges = await payload
    .find({ collection: 'user-badges', where: { user: { equals: friendId } }, limit: 0, depth: 0 })
    .catch(() => null)
  const badgeCount = badges?.totalDocs ?? 0

  // 買過款式(需 shareOwned):名稱+尺寸+顏色+該色縮圖+slug
  const owned: OwnedItem[] = []
  if (shareOwned) {
    // 1) 從訂單收集 productId + 變體顏色/尺寸(variant 需 depth 3)
    const orders = await payload.find({
      collection: 'orders',
      where: { and: [{ customer: { equals: friendId } }, { status: { equals: 'completed' } }] },
      limit: 20,
      depth: 3,
    })
    const raw: { productId: string; color?: string; colorId?: string; size?: string }[] = []
    const seen = new Set<string>()
    for (const o of orders.docs as Array<Record<string, unknown>>) {
      for (const it of ((o.items as Array<Record<string, unknown>>) ?? [])) {
        const pid = relId(it.product)
        if (!pid || seen.has(pid)) continue
        seen.add(pid)
        raw.push({ productId: pid, ...classifyVariant(it.variant) })
        if (raw.length >= 12) break
      }
      if (raw.length >= 12) break
    }
    // 2) 批次查商品取 gallery 縮圖 + slug + 品牌(可靠取圖)
    if (raw.length > 0) {
      const prods = await payload.find({
        collection: 'products',
        where: { id: { in: raw.map((r) => r.productId) } },
        limit: raw.length,
        depth: 3,
      })
      const pmap = new Map(prods.docs.map((p) => [String((p as { id: unknown }).id), p]))
      for (const r of raw) {
        const p = (pmap.get(r.productId) ?? {}) as { title?: string; slug?: string; brand?: unknown }
        const brand = p.brand
        owned.push({
          id: r.productId,
          slug: p.slug ?? '',
          title: p.title ?? '商品',
          color: r.color,
          size: r.size,
          image: imageForColor(p, r.colorId),
          brandSlug:
            brand && typeof brand === 'object' ? (brand as { slug?: string }).slug : undefined,
        })
      }
    }
  }

  // 願望清單 + 收藏品牌(需 shareWish)
  const wishlist: { id: string; slug: string; title: string; image?: string }[] = []
  const brands: { id: string; slug: string; name: string }[] = []
  if (shareWish) {
    const [wl, bf] = await Promise.all([
      payload.find({
        collection: 'wishlist',
        where: { customer: { equals: friendId } },
        limit: 12,
        depth: 0,
      }),
      payload.find({
        collection: 'brand-follows',
        where: { user: { equals: friendId } },
        limit: 20,
        depth: 1,
      }),
    ])
    // 願望清單:收集 productId,批次查商品取圖(同 owned 可靠取圖法)
    const wpids: string[] = []
    const wseen = new Set<string>()
    for (const w of wl.docs as Array<Record<string, unknown>>) {
      const pid = relId(w.product)
      if (pid && !wseen.has(pid)) {
        wseen.add(pid)
        wpids.push(pid)
      }
    }
    if (wpids.length > 0) {
      const wprods = await payload.find({
        collection: 'products',
        where: { id: { in: wpids } },
        limit: wpids.length,
        depth: 2,
      })
      const wmap = new Map(wprods.docs.map((p) => [String((p as { id: unknown }).id), p]))
      for (const pid of wpids) {
        const p = (wmap.get(pid) ?? {}) as { title?: string; slug?: string }
        wishlist.push({ id: pid, slug: p.slug ?? '', title: p.title ?? '商品', image: imageForColor(p) })
      }
    }
    const bseen = new Set<string>()
    for (const f of bf.docs as Array<Record<string, unknown>>) {
      const b = f.brand
      const bid = relId(b)
      if (!bid || bseen.has(bid)) continue
      bseen.add(bid)
      const bo = (b && typeof b === 'object' ? b : {}) as { name?: string; slug?: string }
      brands.push({ id: bid, slug: bo.slug ?? '', name: bo.name ?? '品牌' })
    }
  }

  return {
    name,
    level,
    currentMile: friend.currentMile ?? 0,
    highestMile: friend.highestMile ?? 0,
    badgeCount,
    avatar: userAvatar(friend),
    owned,
    wishlist,
    brands,
    canView: true,
  }
}

export async function getBrandFriendsSocial(
  viewerId: string,
  brandId: string,
): Promise<FriendBrief[]> {
  const payload = await getPayload({ config: configPromise })
  const friendIds = await getFriendIds(viewerId)
  if (friendIds.length === 0) return []
  const followFriends = await optedFriends(payload, friendIds, 'shareWishlistToFriends')
  if (followFriends.size === 0) return []
  const bf = await payload.find({
    collection: 'brand-follows',
    where: {
      and: [{ user: { in: [...followFriends.keys()] } }, { brand: { equals: brandId } }],
    },
    limit: 100,
    depth: 0,
  })
  const seen = new Set<string>()
  const out: FriendBrief[] = []
  for (const f of bf.docs as Array<Record<string, unknown>>) {
    const uid = relId(f.user)
    if (followFriends.has(uid) && !seen.has(uid)) {
      seen.add(uid)
      const fr = followFriends.get(uid)!
      out.push({ id: uid, name: fr.name, avatar: fr.avatar })
    }
  }
  return out
}
