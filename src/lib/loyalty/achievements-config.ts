/**
 * 階梯式成就軌道設定 — 單一真實來源
 *
 * 每條「軌道」對應一個會員數值指標,分多階(tier);跨階即冪等發放 mileReward。
 * 指標皆取自 users 既有/新增欄位(零額外儲存):
 * - totalSpent(累計消費)/ totalItems(累計件數)/ maxCheckinStreak(最高連續簽到)
 * - highestMile(歷史最高哩程 → 代表「曾達成的會員階級」)
 */

export type AchievementMetric = 'totalSpent' | 'totalItems' | 'maxCheckinStreak' | 'highestMile'

export interface AchievementTier {
  level: number // 1..n
  threshold: number
  mileReward: number
  label: string
}

export interface AchievementTrack {
  key: string
  name: string
  lucideIcon: string
  metric: AchievementMetric
  unit: string // 顯示用(「元」「天」「件」「階」)
  tiers: AchievementTier[]
}

export const ACHIEVEMENT_TRACKS: AchievementTrack[] = [
  {
    key: 'spend',
    name: '消費里程碑',
    lucideIcon: 'shopping-bag',
    metric: 'totalSpent',
    unit: 'NT$',
    tiers: [
      { level: 1, threshold: 5000, mileReward: 300, label: 'NT$5,000' },
      { level: 2, threshold: 15000, mileReward: 500, label: 'NT$15,000' },
      { level: 3, threshold: 30000, mileReward: 1000, label: 'NT$30,000' },
      { level: 4, threshold: 60000, mileReward: 2000, label: 'NT$60,000' },
      { level: 5, threshold: 120000, mileReward: 5000, label: 'NT$120,000' },
    ],
  },
  {
    key: 'streak',
    name: '連續簽到',
    lucideIcon: 'flame',
    metric: 'maxCheckinStreak',
    unit: '天',
    tiers: [
      { level: 1, threshold: 7, mileReward: 100, label: '7 天' },
      { level: 2, threshold: 14, mileReward: 300, label: '14 天' },
      { level: 3, threshold: 30, mileReward: 500, label: '30 天' },
      { level: 4, threshold: 60, mileReward: 1000, label: '60 天' },
      { level: 5, threshold: 100, mileReward: 2000, label: '100 天' },
    ],
  },
  {
    key: 'items',
    name: '購買件數',
    lucideIcon: 'shirt',
    metric: 'totalItems',
    unit: '件',
    tiers: [
      { level: 1, threshold: 5, mileReward: 300, label: '5 件' },
      { level: 2, threshold: 15, mileReward: 600, label: '15 件' },
      { level: 3, threshold: 30, mileReward: 1000, label: '30 件' },
      { level: 4, threshold: 60, mileReward: 5000, label: '60 件' },
      { level: 5, threshold: 100, mileReward: 10000, label: '100 件' },
    ],
  },
  {
    // 「曾達成的會員階級」— 用 highestMile(歷史最高,永久)對應各等級 minMile
    key: 'tier',
    name: '會員階級',
    lucideIcon: 'crown',
    metric: 'highestMile',
    unit: 'mile',
    tiers: [
      { level: 1, threshold: 8000, mileReward: 200, label: '銀卡' },
      { level: 2, threshold: 18000, mileReward: 400, label: '金卡' },
      { level: 3, threshold: 30000, mileReward: 800, label: '白金' },
      { level: 4, threshold: 60000, mileReward: 1500, label: '鑽石' },
    ],
  },
]
