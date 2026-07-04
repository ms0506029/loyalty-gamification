/**
 * Atomic User Mile Balance Update
 *
 * 與 src/lib/points/atomic-balance.ts 同款並行安全機制,但作用於 `users.currentMile`。
 * 用 MongoDB `findOneAndUpdate` + `$inc` 確保「讀-修改-寫」原子,無 race condition。
 *
 * Mile = 身份分數(只進、決定會員等級),不可花。年度由 cron 重置。
 * 缺少欄位時 $inc 視為 0,故新用戶免初始化。
 */

import { ObjectId } from 'mongodb'
import type { Payload } from 'payload'

export interface AtomicMileResult {
  success: boolean
  newBalance: number
  error?: string
}

/**
 * 原子更新使用者 mile 餘額(currentMile)。
 *
 * @param payload - Payload instance
 * @param userId - 使用者 ObjectId 字串
 * @param delta - 變動量(mile 只進,通常為正;reset 時可為負或直接覆寫)
 * @returns `{ success, newBalance, error? }`
 */
export async function atomicUpdateUserMile(
  payload: Payload,
  userId: string,
  delta: number,
): Promise<AtomicMileResult> {
  const db = (payload.db as unknown as { connection?: { db?: unknown } })?.connection?.db as
    | { collection: (name: string) => unknown }
    | undefined

  if (!db) {
    return { success: false, newBalance: 0, error: 'DB connection unavailable' }
  }

  let userIdObj: ObjectId
  try {
    userIdObj = new ObjectId(userId)
  } catch {
    return { success: false, newBalance: 0, error: `Invalid userId: ${userId}` }
  }

  try {
    const usersCol = db.collection('users') as {
      findOneAndUpdate: (filter: unknown, update: unknown, options?: unknown) => Promise<unknown>
    }

    // 用 aggregation pipeline:原子 $inc currentMile,並同步以 $max 維護 highestMile(歷史最高,只升)。
    // 負 delta(回滾/年度重置)時 $max(highest, 較低的 current)=highest → 永不降,安全。
    const raw = await usersCol.findOneAndUpdate(
      { _id: userIdObj },
      [
        { $set: { currentMile: { $add: [{ $ifNull: ['$currentMile', 0] }, delta] } } },
        { $set: { highestMile: { $max: [{ $ifNull: ['$highestMile', 0] }, '$currentMile'] } } },
      ],
      { returnDocument: 'after' },
    )

    // 兼容新舊 mongodb driver 回傳格式
    const updatedDoc = (raw && typeof raw === 'object' && 'value' in raw
      ? (raw as { value: unknown }).value
      : raw) as { currentMile?: number } | null

    if (!updatedDoc) {
      return { success: false, newBalance: 0, error: 'User not found' }
    }

    return { success: true, newBalance: updatedDoc.currentMile ?? 0 }
  } catch (err) {
    return {
      success: false,
      newBalance: 0,
      error: err instanceof Error ? err.message : 'Unknown error',
    }
  }
}
