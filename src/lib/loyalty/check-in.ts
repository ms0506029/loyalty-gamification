/**
 * 每日簽到(App 限定 UI;伺服器以 Redis 台灣日界記錄)
 *
 * - 每位用戶每台灣日曆日簽到一次,+30 mile(idempotencyKey checkin:<userId>:<日期>)
 * - 連續簽到:7 天額外 +100、30 天額外 +500
 * - 幸運日:約 10% 機率額外 +30 mile
 * - 重用 try-on rate-limit 的台灣日界輔助;無 Redis 時降級(仍以 mile 冪等防重複)
 */

import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { redis } from '@/lib/redis'
import { taiwanDayStamp } from '@/lib/try-on/rate-limit'
import { awardMile, unlockBadge } from '@/lib/mile'

const lastKey = (u: string) => `checkin:last:${u}`
const streakKey = (u: string) => `checkin:streak:${u}`
const KEEP_SECONDS = 60 * 24 * 3600 // streak 狀態保留 ~60 天

/** 固定排程獎勵日(取代隨機幸運日):連續第 N 天命中即加碼。每 7 天 +100、每 30 天 +500。 */
export function isMilestoneStreak(streak: number): boolean {
  return streak > 0 && (streak % 7 === 0 || streak % 30 === 0)
}

/** 台灣日界 today → YYYY-MM-DD(CheckIns.date 格式) */
function toDateStr(stamp: string): string {
  // taiwanDayStamp 回 YYYYMMDD → 轉 YYYY-MM-DD
  return stamp.length === 8 ? `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}` : stamp
}

/** 寫簽到歷史(供月曆)+ 維護 users.maxCheckinStreak(供成就軌道) */
async function recordCheckInHistory(
  userId: string,
  todayStamp: string,
  baseMile: number,
  bonusMile: number,
  streak: number,
  isMilestone: boolean,
): Promise<void> {
  try {
    const payload = await getPayload({ config: configPromise })
    const date = toDateStr(todayStamp)
    // 防重複:同日同人僅一筆
    const existing = await payload.find({
      collection: 'check-ins',
      where: { and: [{ user: { equals: userId } }, { date: { equals: date } }] },
      limit: 1,
      depth: 0,
    })
    if (existing.docs.length === 0) {
      await payload.create({
        collection: 'check-ins',
        data: { user: userId, date, baseMile, bonusMile, streakDay: streak, isMilestone } as never,
        overrideAccess: true,
      })
    }
    // maxCheckinStreak 取 max
    const u = (await payload.findByID({ collection: 'users', id: userId, depth: 0 })) as {
      maxCheckinStreak?: number
    }
    if (streak > (u.maxCheckinStreak ?? 0)) {
      await payload.update({
        collection: 'users',
        id: userId,
        data: { maxCheckinStreak: streak } as never,
        overrideAccess: true,
      })
    }
  } catch (e) {
    console.error('[check-in] recordHistory failed', e)
  }
}

function yesterdayStamp(now: number): string {
  return taiwanDayStamp(now - 24 * 60 * 60 * 1000)
}

export interface CheckInResult {
  success: boolean
  alreadyCheckedIn: boolean
  mileAwarded: number
  bonusMile: number
  streak: number
  isLuckyDay: boolean
  error?: string
}

export interface CheckInStatus {
  checkedInToday: boolean
  streak: number
}

export async function getCheckInStatus(userId: string): Promise<CheckInStatus> {
  if (!redis) return { checkedInToday: false, streak: 0 }
  try {
    const today = taiwanDayStamp(Date.now())
    // ⚠️ Upstash .get() 會自動 JSON 解析,純數字字串會被還原成 number,故統一轉字串比較
    const last = await redis.get(lastKey(userId))
    const streak = Number((await redis.get(streakKey(userId))) ?? 0)
    return { checkedInToday: last != null && String(last) === today, streak }
  } catch {
    return { checkedInToday: false, streak: 0 }
  }
}

export async function dailyCheckIn(userId: string): Promise<CheckInResult> {
  const now = Date.now()
  const today = taiwanDayStamp(now)

  // 無 Redis 降級:仍發當日 mile(以 mile 冪等鍵防重複),streak 視為 1
  if (!redis) {
    const r = await awardMile({
      userId,
      event: 'daily-checkin',
      idempotencyKey: `checkin:${userId}:${today}`,
    })
    return {
      success: r.success,
      alreadyCheckedIn: !!r.alreadyAwarded,
      mileAwarded: r.mile ?? 0,
      bonusMile: 0,
      streak: 1,
      isLuckyDay: false,
    }
  }

  try {
    // ⚠️ Upstash .get() 會自動 JSON 解析,純數字字串(日期 YYYYMMDD)會被還原成 number,故統一轉字串比較
    const lastRaw = await redis.get(lastKey(userId))
    const last = lastRaw != null ? String(lastRaw) : null
    if (last === today) {
      const streak = Number((await redis.get(streakKey(userId))) ?? 1)
      return {
        success: true,
        alreadyCheckedIn: true,
        mileAwarded: 0,
        bonusMile: 0,
        streak,
        isLuckyDay: false,
      }
    }

    const prevStreak = Number((await redis.get(streakKey(userId))) ?? 0)
    const streak = last === yesterdayStamp(now) ? prevStreak + 1 : 1

    await redis.set(lastKey(userId), today)
    await redis.expire(lastKey(userId), KEEP_SECONDS)
    await redis.set(streakKey(userId), streak)
    await redis.expire(streakKey(userId), KEEP_SECONDS)

    const base = await awardMile({
      userId,
      event: 'daily-checkin',
      idempotencyKey: `checkin:${userId}:${today}`,
    })
    // 首次簽到解鎖徽章(可重複徽章累加)
    void unlockBadge(userId, 'daily-checkin').catch(() => {})

    // 固定排程獎勵日(取代隨機幸運日):連續第 7/14/21/28… 天每 7 天 +100、每 30 天 +500
    let bonusMile = 0
    if (streak > 0 && streak % 7 === 0) {
      const b = await awardMile({
        userId,
        event: 'checkin-streak-7',
        idempotencyKey: `checkin-streak7:${userId}:${today}`,
      })
      bonusMile += b.mile ?? 0
    }
    if (streak > 0 && streak % 30 === 0) {
      const b = await awardMile({
        userId,
        event: 'checkin-streak-30',
        idempotencyKey: `checkin-streak30:${userId}:${today}`,
      })
      bonusMile += b.mile ?? 0
    }

    const isMilestone = isMilestoneStreak(streak)

    // fire-and-forget(不阻塞回應,API 立即回):寫簽到歷史(月曆)+ maxCheckinStreak + 成就冪等補獎
    void recordCheckInHistory(userId, today, base.mile ?? 0, bonusMile, streak, isMilestone)
    void import('@/lib/loyalty/achievements')
      .then((m) => m.reconcileAchievements(userId))
      .catch(() => {})

    // 通知:里程碑日(連續 7/30 倍數)發推播(OS 優先→沒 App 才 LINE);
    //      平日只寫站內鈴鐺,避免每日一則疲勞。
    const totalCheckinMile = (base.mile ?? 0) + bonusMile
    if (totalCheckinMile > 0) {
      if (isMilestone) {
        void import('@/lib/notifications')
          .then(({ notifyMileEarned }) =>
            notifyMileEarned({
              userId,
              amount: totalCheckinMile,
              reasonLabel: `連續簽到 ${streak} 天`,
            }),
          )
          .catch(() => {})
      } else {
        void (async () => {
          try {
            const payload = await getPayload({ config: configPromise })
            const { createInAppNotification } = await import('@/lib/notifications/inapp')
            const dateLabel = new Date().toLocaleDateString('zh-TW', {
              timeZone: 'Asia/Taipei',
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            })
            await createInAppNotification({
              payload,
              recipientId: userId,
              type: 'mile_earned',
              title: '🏅 哩程獲得',
              body: `每日簽到 獲得 ${totalCheckinMile} 哩程 · ${dateLabel} · 目前連續 ${streak} 天`,
              url: '/account',
            })
          } catch {
            /* 站內鈴鐺失敗不影響簽到 */
          }
        })()
      }
    }

    return {
      success: true,
      alreadyCheckedIn: false,
      mileAwarded: base.mile ?? 0,
      bonusMile,
      streak,
      isLuckyDay: false,
    }
  } catch (e) {
    console.error('[check-in] failed', e)
    return {
      success: false,
      alreadyCheckedIn: false,
      mileAwarded: 0,
      bonusMile: 0,
      streak: 0,
      isLuckyDay: false,
      error: e instanceof Error ? e.message : 'Unknown',
    }
  }
}
