/**
 * 忠誠系統站內通知(鈴鐺)
 * 寫入 customer-notifications,供會員中心鈴鐺顯示。
 * 只用於「里程碑/低頻」事件(徽章解鎖、會員升級),避免高頻小額 mile 洗版。
 */

import configPromise from '@payload-config'
import { getPayload } from 'payload'

export async function writeLoyaltyNotification(
  userId: string,
  type: 'mile_earned' | 'badge_unlocked' | 'level_up' | 'mile_expiring_soon' | 'tier_downgraded',
  title: string,
  body: string,
  url = '/account',
): Promise<void> {
  try {
    const payload = await getPayload({ config: configPromise })
    await payload.create({
      collection: 'customer-notifications',
      data: { recipient: userId, type, title, body, url, read: false } as never,
      overrideAccess: true,
    })
  } catch (e) {
    console.error('[loyalty-notify] failed:', e)
  }
}
