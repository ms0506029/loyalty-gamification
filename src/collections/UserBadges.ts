/**
 * UserBadges Collection — 用戶已解鎖徽章
 *
 * 記錄每位用戶解鎖了哪些徽章、何時解鎖、累積幾次(可重複徽章)。
 * 解鎖由 src/lib/mile/badge-service.ts 寫入(後續增量)。
 */

import { adminOnly } from '@/access/adminOnly'
import { adminOrSelf } from '@/access/adminOrSelf'
import type { CollectionConfig } from 'payload'

export const UserBadges: CollectionConfig = {
  slug: 'user-badges',
  labels: { singular: '用戶徽章', plural: '用戶徽章' },
  admin: {
    group: '客戶管理',
    defaultColumns: ['user', 'badge', 'count', 'unlockedAt'],
    description: '用戶已解鎖的徽章',
  },
  access: {
    read: adminOrSelf,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
  fields: [
    {
      name: 'user',
      type: 'relationship',
      relationTo: 'users',
      label: '會員',
      required: true,
      index: true,
    },
    {
      name: 'badge',
      type: 'relationship',
      relationTo: 'badges',
      label: '徽章',
      required: true,
      index: true,
    },
    {
      name: 'unlockedAt',
      type: 'date',
      label: '解鎖時間',
      admin: { readOnly: true },
    },
    {
      name: 'count',
      type: 'number',
      label: '獲得次數',
      defaultValue: 1,
      admin: { readOnly: true, description: '可重複徽章的累積次數' },
    },
    {
      name: 'progress',
      type: 'number',
      label: '進度',
      defaultValue: 0,
      admin: { description: '部分達成的進度值(0-100 或計數),供圖鑑顯示「達成一部分即點亮」' },
    },
  ],
  // user+badge 唯一,由 badge-service 以 find 檢查確保(Payload 無原生 compound unique 宣告)
  indexes: [{ fields: ['user', 'badge'], unique: true }],
  timestamps: true,
}

export default UserBadges
