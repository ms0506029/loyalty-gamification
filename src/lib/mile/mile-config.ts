/**
 * Mile 系統設定 — 單一真實來源
 *
 * 集中所有「行動 → mile」數值與規則(2026-06-22 用戶定案)。
 * 完整脈絡見 memory-bank/retention-engine-master-plan-2026-06-22.md。
 *
 * 雙幣制:points = 可花的錢(1 點 = NT$1,見 src/lib/points);
 *         mile  = 身份分數(決定會員等級,只進、年度重置,本檔)。
 * 消費:NT$1 = 1 mile(商品實付額,排除運費與點數折抵)。
 */

/** mile 行動事件 key(用於 idempotencyKey 與 source) */
export type MileEvent =
  | 'purchase' // 消費(NT$1=1mile)
  | 'first-purchase' // 首次購買
  | 'category-explore' // 跨品類探索(每大類一次)
  | 'enable-push' // 開啟推播通知(一次)
  | 'line-link' // LINE 連動(一次)
  | 'app-download' // 下載 App + 登入(一次)
  | 'complete-profile' // 完善個人檔案(一次)
  | 'register' // 新規會員註冊(一次)
  | 'review-text' // 商品評論(文字)
  | 'review-photo' // 商品評論附圖(額外)
  | 'favorite-product' // 收藏商品
  | 'favorite-brand' // 收藏品牌
  | 'favorite-outfit' // 收藏穿搭
  | 'daily-checkin' // 每日簽到(App 限定)
  | 'checkin-streak-7' // 連續簽到 7 天
  | 'checkin-streak-30' // 連續簽到 30 天
  | 'referral-inviter' // 好友介紹(介紹人)
  | 'referral-invitee' // 好友介紹(被邀人)
  | 'badge-unlock' // 解鎖徽章的獎勵 mile(金額為 badge.mileReward,動態)
  | 'backfill' // 3/27 後舊客回溯
  | 'adjust' // 後台手動調整

/** 固定額度的行動 mile(購買類為動態金額,不在此表) */
export const ACTION_MILE: Partial<Record<MileEvent, number>> = {
  'first-purchase': 200,
  'enable-push': 600,
  'line-link': 500,
  'app-download': 1500,
  'complete-profile': 200,
  register: 100,
  'review-text': 150,
  'review-photo': 150, // 附圖額外加
  'favorite-product': 50,
  'favorite-brand': 50,
  'favorite-outfit': 50,
  'daily-checkin': 30,
  'checkin-streak-7': 100,
  'checkin-streak-30': 500,
  'referral-inviter': 400,
  'referral-invitee': 250,
}

/** 一次性事件(每位用戶終身只發一次) */
export const ONE_TIME_EVENTS: ReadonlySet<MileEvent> = new Set<MileEvent>([
  'first-purchase',
  'enable-push',
  'line-link',
  'app-download',
  'complete-profile',
  'register',
])

/** 行動 mile 年度上限(防刷;消費 mile 不受此限) */
export const ANNUAL_ACTION_MILE_CAP = 8000

/** 各「收藏」類行動的年度次數上限 */
export const FAVORITE_ANNUAL_CAPS: Record<string, number> = {
  'favorite-product': 100,
  'favorite-brand': 30,
  'favorite-outfit': 50,
}

/** App 下載額外贈送的「點數」(非 mile;1 點 = NT$1) */
export const APP_DOWNLOAD_BONUS_POINTS = 150

/** 好友介紹折扣碼設定(被邀人專屬) */
export const REFERRAL_COUPON = {
  discountTwd: 150,
  minPurchaseTwd: 1000,
  validDays: 7,
}

/** 消費 mile 換算:NT$1 = N mile */
export const MILE_PER_TWD = 1

/** mile 年度週期起始月(對標 Daytona 3/1;台灣以 3 月起算)。1-12 */
export const MILE_PERIOD_START_MONTH = 3

/** 回溯起始日(此日(含)之後有訂單的客才回溯補消費 mile) */
export const MILE_BACKFILL_SINCE = '2026-03-27T00:00:00.000Z'
