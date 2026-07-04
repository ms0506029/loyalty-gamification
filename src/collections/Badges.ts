/**
 * Badges Collection — 徽章定義(成就圖鑑)
 *
 * 視覺主視覺 = 概念 J 復古旅行貼紙(badge-assets/journey-badge-master.html)。
 * 圖示用 Lucide(lucideIcon 填 Lucide icon 名,前台以 lucide-react 渲染)。
 * 解鎖紀錄見 user-badges。
 */

import { adminOnly } from '@/access/adminOnly'
import type { CollectionConfig } from 'payload'

export const Badges: CollectionConfig = {
  slug: 'badges',
  labels: { singular: '徽章', plural: '徽章' },
  admin: {
    group: '客戶管理',
    useAsTitle: 'name',
    defaultColumns: ['name', 'key', 'lucideIcon', 'mileReward', 'tier', 'active'],
    description: '成就徽章定義(收集圖鑑)',
  },
  access: {
    read: () => true, // 公開讀取(前台圖鑑)
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
  fields: [
    {
      name: 'key',
      type: 'text',
      label: '徽章代碼',
      required: true,
      unique: true,
      index: true,
      admin: { description: '系統識別碼,例如 first-purchase / first-try-on / diamond' },
    },
    { name: 'name', type: 'text', label: '名稱', required: true },
    { name: 'description', type: 'textarea', label: '說明(解鎖條件文案)' },
    {
      name: 'lucideIcon',
      type: 'text',
      label: 'Lucide 圖示名',
      required: true,
      admin: { description: '例如 user-plus / bell / star / sparkles(見 badge-assets/README.md)' },
    },
    {
      name: 'mileReward',
      type: 'number',
      label: '解鎖獎勵哩程',
      defaultValue: 0,
      admin: { description: '解鎖時發放的 mile(0 = 純成就徽章,如「首次 AI 試衣」)' },
    },
    {
      name: 'tier',
      type: 'select',
      label: '稀有度',
      defaultValue: 'standard',
      options: [
        { label: '一般', value: 'standard' },
        { label: '里程碑', value: 'milestone' },
        { label: '高階', value: 'elite' },
      ],
    },
    {
      name: 'category',
      type: 'select',
      label: '分類',
      options: [
        { label: '入門設定', value: 'onboarding' },
        { label: '購買', value: 'purchase' },
        { label: '互動', value: 'engagement' },
        { label: '社群', value: 'social' },
        { label: '推薦', value: 'referral' },
      ],
    },
    {
      name: 'repeatable',
      type: 'checkbox',
      label: '可重複獲得',
      defaultValue: false,
      admin: { description: '勾選 = 可累積多次(user-badges.count 計數);否則終身一次' },
    },
    {
      name: 'order',
      type: 'number',
      label: '排序',
      defaultValue: 0,
    },
    {
      name: 'active',
      type: 'checkbox',
      label: '啟用',
      defaultValue: true,
    },
  ],
  timestamps: true,
}

export default Badges
