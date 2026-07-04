/**
 * 階梯式成就軌道 — 進度計算 + 冪等補獎
 *
 * - getAchievementProgress(user):純計算,回每軌道目前階段/下一階/進度%。
 * - reconcileAchievements(userId):對已跨越的階梯冪等發 mileReward(idempotencyKey
 *   achievement:<track>:L<level>:<userId>)+ 站內通知。於訂單完成、簽到、升級後呼叫。
 *
 * 指標皆取自 users 欄位,無額外儲存;發獎走 awardMile(event:'adjust',不受行動 mile 上限)。
 */
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { awardMile } from '@/lib/mile'
import { ACHIEVEMENT_TRACKS, type AchievementMetric } from './achievements-config'

interface MetricUser {
  totalSpent?: number
  totalItems?: number
  maxCheckinStreak?: number
  highestMile?: number
}

function metricValue(user: MetricUser, metric: AchievementMetric): number {
  switch (metric) {
    case 'totalSpent':
      return user.totalSpent ?? 0
    case 'totalItems':
      return user.totalItems ?? 0
    case 'maxCheckinStreak':
      return user.maxCheckinStreak ?? 0
    case 'highestMile':
      return user.highestMile ?? 0
  }
}

export interface TrackProgress {
  key: string
  name: string
  lucideIcon: string
  unit: string
  value: number
  currentLevel: number // 0 = 尚未達任何階
  totalLevels: number
  nextThreshold: number | null
  nextLabel: string | null
  progressPct: number // 朝下一階的百分比(滿階=100)
  tiers: { level: number; threshold: number; label: string; mileReward: number; reached: boolean }[]
}

export function getAchievementProgress(user: MetricUser): TrackProgress[] {
  return ACHIEVEMENT_TRACKS.map((track) => {
    const value = metricValue(user, track.metric)
    const reachedTiers = track.tiers.filter((t) => value >= t.threshold)
    const currentLevel = reachedTiers.length
    const nextTier = track.tiers.find((t) => value < t.threshold) ?? null
    const prevThreshold = currentLevel > 0 ? track.tiers[currentLevel - 1].threshold : 0
    const progressPct = nextTier
      ? Math.min(
          100,
          Math.round(((value - prevThreshold) / (nextTier.threshold - prevThreshold)) * 100),
        )
      : 100
    return {
      key: track.key,
      name: track.name,
      lucideIcon: track.lucideIcon,
      unit: track.unit,
      value,
      currentLevel,
      totalLevels: track.tiers.length,
      nextThreshold: nextTier?.threshold ?? null,
      nextLabel: nextTier?.label ?? null,
      progressPct,
      tiers: track.tiers.map((t) => ({
        level: t.level,
        threshold: t.threshold,
        label: t.label,
        mileReward: t.mileReward,
        reached: value >= t.threshold,
      })),
    }
  })
}

export async function reconcileAchievements(
  userId: string,
  opts?: { dryRun?: boolean },
): Promise<{ awarded: number; mile: number }> {
  const dryRun = opts?.dryRun === true
  try {
    const payload = await getPayload({ config: configPromise })
    const user = (await payload.findByID({ collection: 'users', id: userId, depth: 0 })) as MetricUser
    let awarded = 0
    let mile = 0
    for (const track of ACHIEVEMENT_TRACKS) {
      const value = metricValue(user, track.metric)
      for (const tier of track.tiers) {
        if (value < tier.threshold) break // tiers 由低到高,未達即停
        const idem = `achievement:${track.key}:L${tier.level}:${userId}`
        if (dryRun) {
          // 不發放,只估算「尚未發過」的階梯
          const exists = await payload.find({
            collection: 'mile-transactions',
            where: { idempotencyKey: { equals: idem } },
            limit: 1,
            depth: 0,
          })
          if (exists.docs.length === 0) {
            awarded++
            mile += tier.mileReward
          }
          continue
        }
        const r = await awardMile({
          userId,
          event: 'adjust', // 不計入行動 mile 上限
          amount: tier.mileReward,
          idempotencyKey: idem,
          description: `成就解鎖:${track.name} ${tier.label} +${tier.mileReward} mile`,
        })
        if (r.success && !r.alreadyAwarded && (r.mile ?? 0) > 0) {
          awarded++
          mile += r.mile ?? 0
          // 成就解鎖也是哩程獲取 → 走統一通知(OS 優先→沒 App 才 LINE,站內鈴鐺保底)
          try {
            const { notifyMileEarned } = await import('@/lib/notifications')
            await notifyMileEarned({
              userId,
              amount: r.mile ?? 0,
              reasonLabel: `成就解鎖:${track.name} ${tier.label}`,
            })
          } catch {
            /* 通知失敗不影響 */
          }
        }
      }
    }
    return { awarded, mile }
  } catch (e) {
    console.error('[achievements] reconcile failed:', e)
    return { awarded: 0, mile: 0 }
  }
}
