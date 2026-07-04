/**
 * 購買後自動追蹤品牌(Plan 3 新品推播的名單來源)
 *
 * 顧客完成訂單 → 對訂單內商品的品牌建立 soft brand-follow(可於前台取消),
 * 讓新品到貨推播立即有精準名單。冪等(同 user+brand 不重複建立)。
 * 非阻塞,best-effort。
 */

import configPromise from '@payload-config'
import { getPayload } from 'payload'

export async function autoFollowBrandsForOrder(
  orderId: string,
  userId: string,
): Promise<number> {
  try {
    const payload = await getPayload({ config: configPromise })
    const order = (await payload.findByID({
      collection: 'orders',
      id: orderId,
      depth: 2,
    })) as Record<string, unknown>

    const items = (order.items as Array<Record<string, unknown>>) ?? []
    const brandIds = new Set<string>()
    for (const it of items) {
      const product = it.product
      if (product && typeof product === 'object') {
        const brand = (product as { brand?: unknown }).brand
        if (brand && typeof brand === 'object' && 'id' in brand) {
          brandIds.add(String((brand as { id: unknown }).id))
        } else if (typeof brand === 'string') {
          brandIds.add(brand)
        }
      }
    }

    let created = 0
    for (const brandId of brandIds) {
      if (!brandId) continue
      const existing = await payload.find({
        collection: 'brand-follows',
        where: { user: { equals: userId }, brand: { equals: brandId } },
        limit: 1,
        depth: 0,
      })
      if (existing.docs.length === 0) {
        await payload.create({
          collection: 'brand-follows',
          data: {
            user: userId,
            brand: brandId,
            notifyNewProducts: true,
            channel: 'both',
          } as never,
        })
        created += 1
      }
    }
    return created
  } catch (e) {
    console.error('[auto-follow-brands] failed:', e)
    return 0
  }
}
