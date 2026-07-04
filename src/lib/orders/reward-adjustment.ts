/**
 * Reward Points Adjustment
 *
 * 後台訂單商品編輯器 Phase 1 — Q2 自動扣回回饋點數
 * Plan: memory-bank/implementation-plan-order-item-editor.md §15.1 / Step 4.5
 *
 * 邏輯:
 *   - 若 order.completedAt 不存在(=未發點)→ 只更新預估,不動 PointTransaction
 *   - 若 order.completedAt 存在(=已發點):
 *     - 算差額 originalPoints - newPoints
 *     - diff <= 0 → no-op(顧客賺到,不補發)
 *     - diff > 0:
 *       - 餘額 >= diff → atomic -diff + 建 manual-deduct
 *       - 餘額 < diff → 扣到 0,差額寫 settlement.note 由客服處理
 *
 * 隔離原則(§14):純呼叫 atomicUpdateUserPoints,不修改既有 functions
 *
 * 簡化(Phase 1):用 floor(newAmount × pointsRate / 100) 為 newReward 預估值。
 * 這是保守估計,不考慮促銷品/campaign multiplier。Phase 2 再對齊 calculateOrderPoints。
 */

import type { Payload } from 'payload'
import { atomicUpdateUserPoints } from '@/lib/points/atomic-balance'

export type RewardAdjustResult =
  | { action: 'no-op'; reason: string }
  | { action: 'updated-estimate'; newEstimate: number }
  | { action: 'deducted'; amount: number; pointsTxId: string; newBalance: number }
  | {
      action: 'capped'
      deductedAmount: number
      shortfall: number
      pointsTxId: string | null
      settlementNote: string
    }
  | { action: 'error'; error: string }

export interface RewardAdjustContext {
  /** 操作客服 user id(寫入 PointTransaction.operator) */
  actorId?: string
  /** 用於 description */
  orderNumber?: string
}

interface OrderLite {
  id: string
  customer?: string | { id: string } | null
  completedAt?: string | null
  /** 動態欄位:Order schema 沒定義,由 orderCompletionHook 寫入 */
  pointsAwarded?: number | null
}

interface UserMemberLevelLite {
  pointsRate?: number | null
  pointsMultiplier?: number | null
}

/**
 * 重算回饋點數並自動扣回(若已發放)
 *
 * @param payload Payload instance
 * @param order 原訂單(需含 completedAt + customer + 動態 pointsAwarded)
 * @param newAmount 重算後的訂單總額(用於估新點數)
 * @param ctx 操作客服 + 訂單編號
 */
export async function recalculateAndAdjustRewardPoints(
  payload: Payload,
  order: OrderLite,
  newAmount: number,
  ctx: RewardAdjustContext = {},
): Promise<RewardAdjustResult> {
  // 0. 訪客或無 customer → 跳過
  const customerId = typeof order.customer === 'object' ? order.customer?.id : order.customer
  if (!customerId) {
    return { action: 'no-op', reason: '訪客訂單,無會員點數可調整' }
  }

  // 1. 取會員等級 pointsRate
  let pointsRate = 0
  try {
    const user = (await payload.findByID({
      collection: 'users',
      id: String(customerId),
      depth: 1,
    })) as { memberLevel?: UserMemberLevelLite | string | null } | null

    const ml = user?.memberLevel
    if (ml && typeof ml === 'object') {
      // 優先用 pointsRate(現役),fallback 至 pointsMultiplier(deprecated 但部分舊資料還在用)
      pointsRate = (ml.pointsRate as number) ?? (ml.pointsMultiplier as number) ?? 0
    }
  } catch (err) {
    console.error('[reward-adjustment] findByID(user) failed:', err)
    return { action: 'error', error: 'Failed to load user member level' }
  }

  if (pointsRate <= 0) {
    return { action: 'no-op', reason: 'Member level 無點數回饋(pointsRate=0)' }
  }

  // 2. 算新預估
  const newEstimate = Math.max(0, Math.floor((newAmount * pointsRate) / 100))
  const originalAwarded = Math.max(0, Math.floor(order.pointsAwarded ?? 0))

  // 3. completedAt 不存在 → 只更新預估,不動點數
  if (!order.completedAt) {
    // 注意:caller(applyOrderEdit)負責把 newEstimate 寫進 order.pointsAwarded
    return { action: 'updated-estimate', newEstimate }
  }

  // 4. completedAt 存在 → 已發點,算差額
  const diff = originalAwarded - newEstimate
  if (diff <= 0) {
    // 顧客賺到不補發(避免顧客白賺,也避免「編輯後系統送點」混亂)
    return { action: 'no-op', reason: `新預估點數(${newEstimate}) >= 原回饋(${originalAwarded}),無需扣回` }
  }

  // 5. 查當前餘額
  let currentBalance = 0
  try {
    const user = (await payload.findByID({
      collection: 'users',
      id: String(customerId),
      depth: 0,
    })) as { points?: number } | null
    currentBalance = Math.max(0, Math.floor(user?.points ?? 0))
  } catch (err) {
    console.error('[reward-adjustment] failed to read balance:', err)
    return { action: 'error', error: 'Failed to read user point balance' }
  }

  const orderRef = String(order.id)
  const orderLabel = ctx.orderNumber ?? `#${orderRef}`

  // 6. 餘額足夠 → 扣全額
  if (currentBalance >= diff) {
    const atomic = await atomicUpdateUserPoints(payload, String(customerId), -diff)
    if (!atomic.success) {
      return { action: 'error', error: atomic.error ?? 'Atomic deduct failed' }
    }

    try {
      const tx = await payload.create({
        collection: 'point-transactions',
        data: {
          customer: String(customerId),
          type: 'manual-deduct',
          amount: -diff,
          balanceAfter: atomic.newBalance,
          description: `訂單 ${orderLabel} 調整回饋點數補扣`,
          relatedOrder: orderRef,
          ...(ctx.actorId ? { operator: ctx.actorId } : {}),
        } as Record<string, unknown>,
      } as Parameters<typeof payload.create>[0])

      return {
        action: 'deducted',
        amount: diff,
        pointsTxId: String((tx as { id?: string }).id ?? ''),
        newBalance: atomic.newBalance,
      }
    } catch (err) {
      // Rollback atomic if create fails
      await atomicUpdateUserPoints(payload, String(customerId), diff).catch(() => {})
      return {
        action: 'error',
        error: err instanceof Error ? err.message : 'PointTransaction create failed',
      }
    }
  }

  // 7. 餘額不足 → 扣到 0,差額寫進 settlement.note
  const deductible = currentBalance
  const shortfall = diff - deductible

  if (deductible > 0) {
    const atomic = await atomicUpdateUserPoints(payload, String(customerId), -deductible)
    if (!atomic.success) {
      return { action: 'error', error: atomic.error ?? 'Atomic deduct failed' }
    }

    try {
      const tx = await payload.create({
        collection: 'point-transactions',
        data: {
          customer: String(customerId),
          type: 'manual-deduct',
          amount: -deductible,
          balanceAfter: atomic.newBalance,
          description: `訂單 ${orderLabel} 調整回饋點數補扣(餘額不足,部分扣回)`,
          relatedOrder: orderRef,
          ...(ctx.actorId ? { operator: ctx.actorId } : {}),
        } as Record<string, unknown>,
      } as Parameters<typeof payload.create>[0])

      return {
        action: 'capped',
        deductedAmount: deductible,
        shortfall,
        pointsTxId: String((tx as { id?: string }).id ?? ''),
        settlementNote: `回饋點數應扣 ${diff} 點,顧客餘額 ${currentBalance} 點不足,實扣 ${deductible} 點,差額 ${shortfall} 點(等值 NT$${shortfall})請改以現金補追`,
      }
    } catch (err) {
      await atomicUpdateUserPoints(payload, String(customerId), deductible).catch(() => {})
      return {
        action: 'error',
        error: err instanceof Error ? err.message : 'PointTransaction create failed',
      }
    }
  }

  // 餘額 = 0,完全扣不到
  return {
    action: 'capped',
    deductedAmount: 0,
    shortfall: diff,
    pointsTxId: null,
    settlementNote: `回饋點數應扣 ${diff} 點,顧客餘額為 0,完全無法扣回,差額 ${diff} 點(等值 NT$${diff})請改以現金補追`,
  }
}
