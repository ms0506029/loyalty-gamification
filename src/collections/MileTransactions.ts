/**
 * Mile Transactions Collection
 * 哩程(mile)交易紀錄 — 身份分數帳本(決定會員等級,只進、年度重置)
 *
 * 與 PointTransactions 同款設計,但:
 * - mile 不可花、不折抵,僅累積決定等級
 * - 多了 idempotencyKey(unique)防同一事件重複發放
 * - source 記錄行動 key(購買 / 開啟推播 / 簽到 …)
 *
 * 餘額由 src/lib/mile/mile-engine.ts 透過 atomicUpdateUserMile() 原子寫入,
 * balanceAfter 由引擎填入,本 collection 無 afterChange hook(避免 race)。
 */

import { adminOnly } from '@/access/adminOnly'
import { adminOrSelf } from '@/access/adminOrSelf'
import type { CollectionConfig } from 'payload'

export const MileTransactions: CollectionConfig = {
  slug: 'mile-transactions',
  labels: {
    singular: '哩程交易',
    plural: '哩程交易紀錄',
  },
  admin: {
    group: '客戶管理',
    defaultColumns: ['customer', 'type', 'amount', 'source', 'description', 'createdAt'],
    description: '會員哩程(等級分數)增減紀錄',
  },
  access: {
    read: adminOrSelf,
    create: adminOnly,
    update: adminOnly,
    delete: adminOnly,
  },
  fields: [
    {
      name: 'customer',
      type: 'relationship',
      relationTo: 'users',
      label: '會員',
      required: true,
      index: true,
    },
    {
      name: 'type',
      type: 'select',
      label: '類型',
      required: true,
      options: [
        { label: '消費獲得', value: 'purchase' },
        { label: '行動獲得', value: 'action' },
        { label: '回溯補發', value: 'backfill' },
        { label: '手動調整', value: 'adjust' },
        { label: '年度重置', value: 'reset' },
      ],
      admin: { position: 'sidebar' },
    },
    {
      name: 'amount',
      type: 'number',
      label: '哩程',
      required: true,
      admin: { description: '正數為增加(reset 可為負/歸零)' },
    },
    {
      name: 'balanceAfter',
      type: 'number',
      label: '交易後餘額',
      admin: { readOnly: true, description: '系統自動計算(本期累積)' },
    },
    {
      name: 'source',
      type: 'text',
      label: '來源行動',
      index: true,
      admin: {
        description: '行動 key,例如 purchase / enable-push / daily-checkin / review-photo',
      },
    },
    {
      name: 'description',
      type: 'text',
      label: '說明',
    },
    {
      name: 'relatedOrder',
      type: 'relationship',
      relationTo: 'orders',
      label: '關聯訂單',
    },
    {
      name: 'idempotencyKey',
      type: 'text',
      label: '冪等鍵',
      unique: true,
      index: true,
      admin: {
        position: 'sidebar',
        description: '防同一事件重複發放,例如 purchase:<orderId> / action:enable-push:<userId> / checkin:<userId>:<日期>',
      },
    },
    {
      name: 'operator',
      type: 'relationship',
      relationTo: 'users',
      label: '操作者',
      admin: { position: 'sidebar', description: '手動調整時的操作人員' },
    },
  ],
  timestamps: true,
}

export default MileTransactions
