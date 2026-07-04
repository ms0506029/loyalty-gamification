/**
 * 依「本期累積 mile」選出最高符合的會員等級。
 *
 * 與 src/lib/points/resolve-target-level.ts 同邏輯,但門檻改用 minMile。
 * 1. 依 minMile 由高到低,回傳第一個 currentMile >= minMile 的等級。
 * 2. 無符合 → 回退 isDefault。
 * 3. 再無 → 回退門檻最低(排序後最後一筆)。
 *
 * 純函式、不可變,方便單元測試。
 */
export interface MileRankableLevel {
  minMile?: number | null
  isDefault?: boolean | null
}

export function resolveMileLevel<T extends MileRankableLevel>(
  currentMile: number,
  levels: T[],
): T | null {
  if (!levels || levels.length === 0) return null

  const sorted = [...levels].sort((a, b) => (b.minMile ?? 0) - (a.minMile ?? 0))

  const match = sorted.find((level) => currentMile >= (level.minMile ?? 0))
  if (match) return match

  const fallback = sorted.find((level) => level.isDefault)
  return fallback ?? sorted[sorted.length - 1] ?? null
}
