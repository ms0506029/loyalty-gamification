/**
 * Mile Engine — 哩程引擎(身份分數)
 *
 * 與 src/lib/points/points-engine.ts 同款架構:
 * - awardMile():冪等發放(idempotencyKey)+ 原子 $inc currentMile + 寫帳本 + 重算等級
 * - recomputeStage():依 currentMile 升等(只升不降,降級由 cron 年度重置處理)
 *
 * 雙幣制:此檔只處理 mile(等級分數);可花的 points 走 src/lib/points。
 * 數值規則集中於 mile-config.ts。
 *
 * ⚠️ 通知:awardMile 回傳結果,由呼叫端(trigger 整合增量)以 NotificationOrchestrator
 *    發「獲得 mile / 升等」通知(大額即時、小額聚合)。本引擎不直接發通知以免耦合。
 */

import configPromise from '@payload-config'
import { getPayload } from 'payload'
import type { Payload } from 'payload'
import { atomicUpdateUserMile } from './atomic-mile'
import { resolveMileLevel } from './resolve-mile-level'
import {
  ACTION_MILE,
  ANNUAL_ACTION_MILE_CAP,
  MILE_PERIOD_START_MONTH,
  ONE_TIME_EVENTS,
  type MileEvent,
} from './mile-config'

export interface AwardMileInput {
  userId: string
  event: MileEvent
  /** 動態金額(purchase / backfill / category-explore 用);省略則取 ACTION_MILE[event] */
  amount?: number
  /** 冪等鍵;一次性事件可省略(自動用 action:<event>:<userId>) */
  idempotencyKey?: string
  description?: string
  relatedOrder?: string
  operatorId?: string
}

export interface AwardMileResult {
  success: boolean
  mile?: number
  newBalance?: number
  alreadyAwarded?: boolean
  cappedAt?: number
  error?: string
}

/** mile 帳本 type 由 event 推導 */
function resolveTxType(event: MileEvent): 'purchase' | 'action' | 'backfill' | 'adjust' {
  if (event === 'purchase' || event === 'first-purchase') return 'purchase'
  if (event === 'backfill') return 'backfill'
  if (event === 'adjust') return 'adjust'
  return 'action'
}

/** 本期(年度)起始日 — 對標 Daytona,以 MILE_PERIOD_START_MONTH 月 1 日為界 */
export function currentMilePeriodStart(now: Date = new Date()): Date {
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth() + 1
  const startYear = m >= MILE_PERIOD_START_MONTH ? y : y - 1
  return new Date(Date.UTC(startYear, MILE_PERIOD_START_MONTH - 1, 1))
}

/** 取得「滾動近 365 天」已累積的行動 mile 總和(供行動 mile 上限檢查) */
async function getActionMileThisPeriod(payload: Payload, userId: string): Promise<number> {
  try {
    const since = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000)
    const res = await payload.find({
      collection: 'mile-transactions',
      where: {
        customer: { equals: userId },
        type: { equals: 'action' },
        createdAt: { greater_than_equal: since.toISOString() },
      },
      limit: 1000,
      depth: 0,
    })
    return res.docs.reduce((sum, d) => sum + ((d as { amount?: number }).amount ?? 0), 0)
  } catch {
    return 0
  }
}

/**
 * 發放 mile(冪等)。
 */
export async function awardMile(input: AwardMileInput): Promise<AwardMileResult> {
  const { userId, event, relatedOrder, operatorId } = input
  try {
    const payload = await getPayload({ config: configPromise })

    // 1. 決定金額
    const amount = input.amount ?? ACTION_MILE[event]
    if (amount === undefined || amount === null) {
      return { success: false, error: `No mile amount for event: ${event}` }
    }
    if (amount <= 0) {
      return { success: true, mile: 0 }
    }

    // 2. 冪等鍵(一次性事件自動生成)
    const idempotencyKey =
      input.idempotencyKey ??
      (ONE_TIME_EVENTS.has(event) ? `action:${event}:${userId}` : undefined)

    if (idempotencyKey) {
      const existing = await payload.find({
        collection: 'mile-transactions',
        where: { idempotencyKey: { equals: idempotencyKey } },
        limit: 1,
        depth: 0,
      })
      if (existing.docs.length > 0) {
        return { success: true, mile: 0, alreadyAwarded: true }
      }
    }

    const txType = resolveTxType(event)

    // 3. 行動 mile 年度上限(消費/回溯不受限)
    let grant = amount
    if (txType === 'action') {
      const used = await getActionMileThisPeriod(payload, userId)
      const remaining = Math.max(0, ANNUAL_ACTION_MILE_CAP - used)
      if (remaining <= 0) {
        return { success: true, mile: 0, cappedAt: ANNUAL_ACTION_MILE_CAP }
      }
      if (grant > remaining) grant = remaining
    }

    // 4. 原子 $inc currentMile
    const atomic = await atomicUpdateUserMile(payload, userId, grant)
    if (!atomic.success) {
      return { success: false, error: `Atomic mile update failed: ${atomic.error ?? 'unknown'}` }
    }

    // 5. 寫帳本(含 balanceAfter + idempotencyKey)
    const data: Record<string, unknown> = {
      customer: userId,
      type: txType,
      amount: grant,
      balanceAfter: atomic.newBalance,
      source: event,
      description: input.description ?? defaultDescription(event, grant),
    }
    if (idempotencyKey) data.idempotencyKey = idempotencyKey
    if (relatedOrder && /^[0-9a-fA-F]{24}$/.test(relatedOrder)) data.relatedOrder = relatedOrder
    if (operatorId) data.operator = operatorId

    try {
      await payload.create({ collection: 'mile-transactions', data: data as never })
    } catch (err) {
      // 唯一鍵衝突 = 並行重複發放,視為已發放(回滾剛剛的 $inc)
      const msg = err instanceof Error ? err.message : String(err)
      if (idempotencyKey && /duplicate|E11000|unique/i.test(msg)) {
        await atomicUpdateUserMile(payload, userId, -grant)
        return { success: true, mile: 0, alreadyAwarded: true }
      }
      throw err
    }

    return { success: true, mile: grant, newBalance: atomic.newBalance }
  } catch (error) {
    console.error('[MileEngine] awardMile failed:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

function defaultDescription(event: MileEvent, amount: number): string {
  const labels: Partial<Record<MileEvent, string>> = {
    purchase: '消費獲得哩程',
    'first-purchase': '首次購買',
    'category-explore': '跨品類探索',
    'enable-push': '開啟推播通知',
    'line-link': 'LINE 連動',
    'app-download': '下載 App',
    'complete-profile': '完善個人檔案',
    register: '新規會員註冊',
    'review-text': '商品評論',
    'review-photo': '商品評論附圖',
    'favorite-product': '收藏商品',
    'favorite-brand': '收藏品牌',
    'favorite-outfit': '收藏穿搭',
    'daily-checkin': '每日簽到',
    'checkin-streak-7': '連續簽到 7 天',
    'checkin-streak-30': '連續簽到 30 天',
    'referral-inviter': '好友介紹獎勵',
    'referral-invitee': '新人加入獎勵',
    backfill: '哩程回溯補發',
  }
  return `${labels[event] ?? event} +${amount} mile`
}

/**
 * 依 currentMile 重算會員等級(只升不降)。
 * 降級由 mile 年度重置 cron 處理(後續增量)。
 */
export async function recomputeStage(userId: string): Promise<{
  upgraded: boolean
  oldLevel?: string
  newLevel?: string
}> {
  try {
    const payload = await getPayload({ config: configPromise })

    const user = await payload.findByID({ collection: 'users', id: userId, depth: 1 })
    const currentLevelObj = (user as { memberLevel?: unknown }).memberLevel as
      | { id?: string; order?: number; name?: string }
      | string
      | undefined
    const currentLevelId =
      typeof currentLevelObj === 'object' ? currentLevelObj?.id : currentLevelObj
    const currentLevelOrder =
      typeof currentLevelObj === 'object' ? (currentLevelObj?.order ?? -1) : -1
    const currentMile = (user as { currentMile?: number }).currentMile || 0

    const allLevels = await payload.find({
      collection: 'member-levels',
      sort: '-minMile',
      limit: 100,
    })
    if (allLevels.docs.length === 0) return { upgraded: false }

    // 安全防護:minMile 尚未設定(全為 0)時不動等級,
    // 避免 seed 前 resolveMileLevel 把所有人誤升到高等級。
    const hasMileThresholds = (allLevels.docs as Array<{ minMile?: number }>).some(
      (l) => (l.minMile ?? 0) > 0,
    )
    if (!hasMileThresholds) return { upgraded: false }

    // 維護 highestMile(歷史最高,永久)與 renewedThisWindow(本窗口是否已達目前等級門檻)
    const currentTierMinMile =
      typeof currentLevelObj === 'object'
        ? (currentLevelObj as { minMile?: number })?.minMile ?? 0
        : 0
    const highestMile = (user as { highestMile?: number }).highestMile ?? 0
    const renewed = currentTierMinMile > 0 && currentMile >= currentTierMinMile
    const maintenance: Record<string, unknown> = {}
    if (currentMile > highestMile) maintenance.highestMile = currentMile
    if (renewed !== ((user as { renewedThisWindow?: boolean }).renewedThisWindow ?? false)) {
      maintenance.renewedThisWindow = renewed
    }
    if (Object.keys(maintenance).length > 0) {
      await payload
        .update({ collection: 'users', id: userId, data: maintenance as never })
        .catch(() => {})
    }

    const targetLevel = resolveMileLevel(currentMile, allLevels.docs as never[]) as
      | { id?: string; order?: number; name?: string }
      | null
    if (!targetLevel) return { upgraded: false }

    const targetLevelOrder = targetLevel.order ?? 0

    // 只升不降
    if (targetLevel.id === currentLevelId || targetLevelOrder <= currentLevelOrder) {
      return { upgraded: false }
    }

    // 升等 = 開啟該等級的續會窗口(1 年內需再賺滿其 minMile 才續會),且當下視為已續會
    const renewalDueAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString()
    await payload.update({
      collection: 'users',
      id: userId,
      data: { memberLevel: targetLevel.id, renewalDueAt, renewedThisWindow: true } as never,
    })

    // 升級通知:OS 優先 → 沒 OS 才 LINE(站內鈴鐺由 orchestrator 一併寫)。
    // 集中於此 → 下單/cron/行動 mile 所有升級路徑統一,且不重複。
    try {
      const tl = targetLevel as Record<string, unknown>
      const customerName = (user as { name?: string }).name || ''
      const oldLevelName =
        typeof currentLevelObj === 'object' ? currentLevelObj?.name ?? '一般會員' : '一般會員'
      const serverURL = process.env.NEXT_PUBLIC_SERVER_URL || 'https://example.com'
      const { NotificationOrchestrator, NotificationType } = await import('@/lib/notifications')
      await NotificationOrchestrator.send({
        type: NotificationType.LEVEL_UP,
        customerId: userId,
        payload: {
          customerName,
          oldLevel: oldLevelName,
          newLevel: targetLevel.name ?? '',
          newLevelCode: tl.code as string | undefined,
          benefits: {
            discountPercent: tl.discountPercent as number | null,
            minCartForDiscount: tl.minCartForDiscount as number | null,
            pointsRate: tl.pointsRate as number | null,
            promoPointsRate: tl.promoPointsRate as number | null,
            freeShippingThreshold: tl.freeShippingThreshold as number | null,
            birthdayFreeShipping: tl.birthdayFreeShipping as boolean | null,
            birthdayBonus: tl.birthdayBonus as number | null,
          },
          accountUrl: `${serverURL}/account`,
        },
      })
    } catch (e) {
      console.error('[MileEngine] level-up 通知失敗:', e)
    }

    return {
      upgraded: true,
      oldLevel: typeof currentLevelObj === 'object' ? currentLevelObj?.name : currentLevelObj,
      newLevel: targetLevel.name,
    }
  } catch (error) {
    console.error('[MileEngine] recomputeStage failed:', error)
    return { upgraded: false }
  }
}
