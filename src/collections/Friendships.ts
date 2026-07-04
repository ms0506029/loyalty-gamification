/**
 * Friendships — 好友關係(雙向互加,需對方同意)
 *
 * requester 發出 → status='pending';addressee 接受 → 'accepted'(拒絕則刪除)。
 * 「是否好友」查詢:$or(requester|addressee 命中該人)且 status='accepted'。
 * 所有操作走 /api/friends/* endpoints(overrideAccess + 手動驗證雙方身分)。
 */
import { adminOnly } from '@/access/adminOnly'
import type { CollectionConfig } from 'payload'

export const Friendships: CollectionConfig = {
  slug: 'friendships',
  labels: { singular: '好友關係', plural: '好友關係' },
  admin: {
    group: '客戶管理',
    defaultColumns: ['requester', 'addressee', 'status', 'respondedAt', 'createdAt'],
    description: '會員好友關係(雙向互加)',
  },
  access: {
    read: adminOnly, // 前台一律走 API(overrideAccess)
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
  fields: [
    { name: 'requester', type: 'relationship', relationTo: 'users', required: true, index: true, label: '發起人' },
    { name: 'addressee', type: 'relationship', relationTo: 'users', required: true, index: true, label: '接收人' },
    {
      name: 'status',
      type: 'select',
      defaultValue: 'pending',
      options: [
        { label: '待接受', value: 'pending' },
        { label: '已成為好友', value: 'accepted' },
      ],
      admin: { position: 'sidebar' },
    },
    { name: 'respondedAt', type: 'date', admin: { readOnly: true } },
  ],
  timestamps: true,
}

export default Friendships
