/**
 * 新會員註冊 mile hook
 *
 * 掛在 Users.afterChange。新用戶建立時發放「新規會員註冊」mile(+100,一次性)。
 * awardMile 以 action:register:<userId> 自動冪等,故即使 hook 多次觸發也只發一次。
 * 非阻塞,絕不影響使用者建立流程。
 */

import type { CollectionAfterChangeHook } from 'payload'
import { awardMile, unlockBadge } from '@/lib/mile'

export const awardRegisterMileHook: CollectionAfterChangeHook = ({ doc, operation }) => {
  if (operation !== 'create') return doc
  const userId = (doc as { id?: string | number }).id
  if (!userId) return doc

  const uid = String(userId)
  void awardMile({ userId: uid, event: 'register' })
    .then(async (res) => {
      await unlockBadge(uid, 'register')
      // 首次註冊才發哩程獲得通知(冪等命中不發)
      if (res.success && !res.alreadyAwarded && (res.mile ?? 0) > 0) {
        const { notifyMileEarned } = await import('@/lib/notifications')
        await notifyMileEarned({ userId: uid, amount: res.mile ?? 0, reasonLabel: '新會員註冊獎勵' })
      }
    })
    .catch((e) => console.error('[awardRegisterMile] failed:', e))
  return doc
}
