/**
 * 徽章解鎖服務
 *
 * unlockBadge():冪等解鎖(user+badge 唯一),建立 user-badges 紀錄,
 * 並發放該徽章的 mileReward(若 > 0)。可重複徽章累加 count。
 *
 * 視覺主視覺 = 概念 J 復古旅行貼紙(badge-assets/journey-badge-master.html)。
 */

import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { awardMile } from './mile-engine'

export interface UnlockBadgeResult {
  success: boolean
  unlocked: boolean // 本次是否新解鎖(false = 已擁有且不可重複)
  mileAwarded: number
  error?: string
}

export async function unlockBadge(userId: string, badgeKey: string): Promise<UnlockBadgeResult> {
  try {
    const payload = await getPayload({ config: configPromise })

    // 取得徽章定義
    const badgeRes = await payload.find({
      collection: 'badges',
      where: { key: { equals: badgeKey }, active: { equals: true } },
      limit: 1,
      depth: 0,
    })
    const badge = badgeRes.docs[0] as
      | { id: string; mileReward?: number; repeatable?: boolean; name?: string }
      | undefined
    if (!badge) return { success: false, unlocked: false, mileAwarded: 0, error: 'Badge not found' }

    // 是否已擁有
    const existingRes = await payload.find({
      collection: 'user-badges',
      where: { user: { equals: userId }, badge: { equals: badge.id } },
      limit: 1,
      depth: 0,
    })
    const existing = existingRes.docs[0] as { id: string; count?: number } | undefined

    if (existing && !badge.repeatable) {
      return { success: true, unlocked: false, mileAwarded: 0 }
    }

    if (existing && badge.repeatable) {
      await payload.update({
        collection: 'user-badges',
        id: existing.id,
        data: { count: (existing.count ?? 1) + 1 } as never,
      })
    } else {
      await payload.create({
        collection: 'user-badges',
        data: {
          user: userId,
          badge: badge.id,
          unlockedAt: new Date().toISOString(),
          count: 1,
        } as never,
      })
    }

    // 發放徽章獎勵 mile(冪等鍵以 badge+user;可重複徽章每次給 → 加 count 維度)
    let mileAwarded = 0
    if ((badge.mileReward ?? 0) > 0) {
      const idemSuffix = badge.repeatable ? `:${(existing?.count ?? 0) + 1}` : ''
      const r = await awardMile({
        userId,
        event: 'badge-unlock',
        amount: badge.mileReward,
        idempotencyKey: `badge:${badgeKey}:${userId}${idemSuffix}`,
        description: `解鎖徽章「${badge.name ?? badgeKey}」`,
      })
      mileAwarded = r.mile ?? 0
    }

    // 站內通知(鈴鐺)— 新解鎖徽章
    try {
      const { writeLoyaltyNotification } = await import('@/lib/loyalty/notify-inapp')
      await writeLoyaltyNotification(
        userId,
        'badge_unlocked',
        '🎖️ 解鎖新徽章',
        `恭喜解鎖「${badge.name ?? badgeKey}」徽章!`,
      )
    } catch {
      /* 通知失敗不影響解鎖 */
    }

    return { success: true, unlocked: true, mileAwarded }
  } catch (e) {
    console.error('[badge-service] unlockBadge failed:', e)
    return {
      success: false,
      unlocked: false,
      mileAwarded: 0,
      error: e instanceof Error ? e.message : 'Unknown',
    }
  }
}
