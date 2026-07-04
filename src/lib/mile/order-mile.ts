/**
 * 訂單消費 mile 發放
 *
 * 由 points-engine.processOrderCompletion() 呼叫(涵蓋列印標籤主路徑 + hook fallback + backfill)。
 * mile = 商品實付額(排除運費與點數折抵),NT$1 = 1 mile。冪等鍵 purchase:<orderId>。
 */

import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { awardMile, recomputeStage } from './mile-engine'
import { unlockBadge } from './badge-service'
import { MILE_PER_TWD } from './mile-config'

interface MileLineItem {
  price?: number
  quantity?: number
}

export async function awardOrderMile(
  orderId: string,
  userId: string,
  items: MileLineItem[],
): Promise<{ mile: number }> {
  try {
    const payload = await getPayload({ config: configPromise })

    // 商品實付額(排除運費 — 運費非 item;item.price = 折扣後實付單價)
    const productSubtotal = items.reduce(
      (sum, it) => sum + (it.price ?? 0) * (it.quantity || 1),
      0,
    )

    // 排除點數折抵:該訂單已用掉的點數(1 點 = NT$1)不計入 mile,避免「用賺到的點買東西又賺 mile」
    let redeemed = 0
    if (/^[0-9a-fA-F]{24}$/.test(orderId)) {
      const redeemTx = await payload.find({
        collection: 'point-transactions',
        where: { relatedOrder: { equals: orderId }, type: { equals: 'redeem' } },
        limit: 50,
        depth: 0,
      })
      redeemed = redeemTx.docs.reduce(
        (s, t) => s + Math.abs((t as { amount?: number }).amount ?? 0),
        0,
      )
    }

    const mileBase = Math.max(0, Math.round((productSubtotal - redeemed) * MILE_PER_TWD))

    // 本次訂單實際入帳哩程總額(消費 + 首購),供下單回饋通知合併顯示
    let mileTotal = 0

    if (mileBase > 0) {
      const pr = await awardMile({
        userId,
        event: 'purchase',
        amount: mileBase,
        idempotencyKey: `purchase:${orderId}`,
        relatedOrder: orderId,
      })
      mileTotal += pr.mile ?? 0
    }

    // 首次購買 mile(一次性 event,自動冪等 → 僅首張完成訂單發放)+ 徽章
    const fp = await awardMile({ userId, event: 'first-purchase' })
    if (fp.success && !fp.alreadyAwarded) {
      mileTotal += fp.mile ?? 0
      await unlockBadge(userId, 'first-purchase').catch(() => {})
    }

    // 依 mile 重算等級(只升不降;與既有 spent 升等並存且收斂)
    await recomputeStage(userId)

    // 滾動哩程到期日:最後一次完成消費 + 365 天(整年無消費 → 由續會 cron 歸零降級)
    // + 累加購買件數(成就軌道)
    const itemCount = items.reduce((s, it) => s + (it.quantity || 1), 0)
    const mileExpiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString()
    try {
      const cur = (await payload.findByID({ collection: 'users', id: userId, depth: 0 })) as {
        totalItems?: number
      }
      await payload.update({
        collection: 'users',
        id: userId,
        data: { mileExpiresAt, totalItems: (cur.totalItems ?? 0) + itemCount } as never,
      })
    } catch {
      /* 非致命 */
    }

    // 階梯成就冪等補獎(消費金額/件數可能跨階)
    try {
      const { reconcileAchievements } = await import('@/lib/loyalty/achievements')
      await reconcileAchievements(userId)
    } catch {
      /* 成就補獎失敗不影響訂單 mile */
    }

    return { mile: mileTotal }
  } catch (e) {
    console.error('[Mile] awardOrderMile failed:', e)
    return { mile: 0 }
  }
}
