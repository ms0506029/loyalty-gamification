/**
 * Mile 系統公開介面
 */
export { awardMile, recomputeStage, currentMilePeriodStart } from './mile-engine'
export { awardOrderMile } from './order-mile'
export { unlockBadge } from './badge-service'
export type { UnlockBadgeResult } from './badge-service'
export type { AwardMileInput, AwardMileResult } from './mile-engine'
export { atomicUpdateUserMile } from './atomic-mile'
export { resolveMileLevel } from './resolve-mile-level'
export type { MileRankableLevel } from './resolve-mile-level'
export * from './mile-config'
