/**
 * 好友介紹(Plan 6)
 * - getOrCreateReferralCode:取得/產生會員專屬邀請碼
 * - claimReferral:被介紹人 LINE 註冊後領取 → 介紹人+400 mile、被介紹人+250 mile + NT$150券
 *   防詐:被介紹人須 LINE 綁定、不可自我介紹、每被介紹人一次、ip-fingerprint 去重。
 */

import configPromise from '@payload-config'
import { getPayload } from 'payload'
import type { Payload } from 'payload'
import { awardMile, unlockBadge } from '@/lib/mile'
import { REFERRAL_COUPON } from '@/lib/mile/mile-config'

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
function genCode(len = 8): string {
  let s = ''
  for (let i = 0; i < len; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]
  return s
}

export async function getOrCreateReferralCode(userId: string): Promise<string> {
  const payload = await getPayload({ config: configPromise })
  const u = (await payload.findByID({ collection: 'users', id: userId, depth: 0 })) as {
    referralCode?: string
  }
  if (u.referralCode) return u.referralCode
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = genCode()
    const exists = await payload.find({
      collection: 'users',
      where: { referralCode: { equals: code } },
      limit: 1,
      depth: 0,
    })
    if (exists.docs.length === 0) {
      await payload.update({
        collection: 'users',
        id: userId,
        data: { referralCode: code } as never,
        overrideAccess: true,
      })
      return code
    }
  }
  throw new Error('無法產生邀請碼')
}

async function findOrCreateReferralPromotion(payload: Payload): Promise<string> {
  const existing = await payload.find({
    collection: 'promotions',
    where: { code: { equals: 'REFERRAL-WELCOME' } },
    limit: 1,
    depth: 0,
  })
  if (existing.docs.length > 0) return String(existing.docs[0].id)
  const created = await payload.create({
    collection: 'promotions',
    data: {
      name: '新人介紹券',
      code: 'REFERRAL-WELCOME',
      type: 'fixed',
      value: REFERRAL_COUPON.discountTwd,
      minPurchase: REFERRAL_COUPON.minPurchaseTwd,
      status: 'active',
      stackable: false,
      // promotions 必填:開始/結束日期。介紹券長期有效(個別券到期由 user-coupons.expiresAt 控管)
      startDate: new Date().toISOString(),
      endDate: new Date(Date.now() + 10 * 365 * 86400000).toISOString(),
    } as never,
    overrideAccess: true,
  })
  return String(created.id)
}

export interface ClaimResult {
  success: boolean
  error?: string
  inviterMile?: number
  refereeMile?: number
  couponCode?: string
}

export async function claimReferral(
  refereeId: string,
  code: string,
  fingerprint?: string,
): Promise<ClaimResult> {
  const payload = await getPayload({ config: configPromise })

  const referee = (await payload.findByID({ collection: 'users', id: refereeId, depth: 0 })) as {
    lineUserId?: string
  }
  if (!referee.lineUserId) return { success: false, error: '請先完成 LINE 連動再領取' }

  const refRes = await payload.find({
    collection: 'users',
    where: { referralCode: { equals: code.trim().toUpperCase() } },
    limit: 1,
    depth: 0,
  })
  if (refRes.docs.length === 0) return { success: false, error: '邀請碼無效' }
  const referrerId = String(refRes.docs[0].id)
  if (referrerId === refereeId) return { success: false, error: '不能使用自己的邀請碼' }

  const already = await payload.find({
    collection: 'referrals',
    where: { referee: { equals: refereeId } },
    limit: 1,
    depth: 0,
  })
  if (already.docs.length > 0) return { success: false, error: '您已使用過邀請碼' }

  if (fingerprint) {
    const fp = await payload.find({
      collection: 'referrals',
      where: { fingerprint: { equals: fingerprint } },
      limit: 1,
      depth: 0,
    })
    if (fp.docs.length > 0) return { success: false, error: '此裝置已使用過邀請' }
  }

  const inv = await awardMile({
    userId: referrerId,
    event: 'referral-inviter',
    idempotencyKey: `referral-inviter:${refereeId}`,
    description: '好友介紹獎勵',
  })
  const ree = await awardMile({
    userId: refereeId,
    event: 'referral-invitee',
    idempotencyKey: `referral-invitee:${refereeId}`,
    description: '新人加入獎勵',
  })

  const promoId = await findOrCreateReferralPromotion(payload)
  const couponCode = `RW-${genCode(6)}`
  const expiresAt = new Date(Date.now() + REFERRAL_COUPON.validDays * 86400000).toISOString()
  await payload.create({
    collection: 'user-coupons',
    data: {
      code: couponCode,
      user: refereeId,
      promotion: promoId,
      campaignId: 'referral',
      status: 'issued',
      expiresAt,
    } as never,
    overrideAccess: true,
  })

  await unlockBadge(referrerId, 'referral').catch(() => {})

  await payload.create({
    collection: 'referrals',
    data: {
      referrer: referrerId,
      referee: refereeId,
      status: 'rewarded',
      inviterMile: inv.mile ?? 0,
      refereeMile: ree.mile ?? 0,
      couponCode,
      fingerprint,
      rewardedAt: new Date().toISOString(),
    } as never,
    overrideAccess: true,
  })

  // 通知:介紹人 + 被介紹人 各發哩程獲得通知(OS 優先→沒 App 才 LINE,站內鈴鐺保底)。
  const inviterMile = inv.mile ?? 0
  const refereeMile = ree.mile ?? 0
  try {
    const { notifyMileEarned } = await import('@/lib/notifications')
    if (inviterMile > 0) {
      await notifyMileEarned({ userId: referrerId, amount: inviterMile, reasonLabel: '好友介紹獎勵' })
    }
    if (refereeMile > 0) {
      await notifyMileEarned({ userId: refereeId, amount: refereeMile, reasonLabel: '新人加入獎勵' })
    }
  } catch {
    /* 通知失敗不影響領取結果 */
  }

  return { success: true, inviterMile, refereeMile, couponCode }
}
