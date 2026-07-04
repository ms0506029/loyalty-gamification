'use client'

/**
 * LoyaltyHub — 會員中心忠誠區塊
 * 顯示:本期哩程 + 等級進度(依 mile)+ 每日簽到 + 徽章圖鑑(概念 J)。
 * 資料來自 /api/badges(公開)、/api/user-badges(本人)、/api/loyalty/check-in。
 */

import { useEffect, useState } from 'react'
import { CalendarCheck, Trophy, Flame, X } from 'lucide-react'
import { JourneyBadge } from './JourneyBadge'
import { AchievementTracks } from './AchievementTracks'
import { CheckInCalendar } from './CheckInCalendar'

interface MileLevel {
  name: string
  order: number
  minMile: number
}

interface BadgeDef {
  key: string
  name: string
  lucideIcon: string
  description?: string
  order?: number
}

/** 徽章引導:達成方式 + 獎勵文案 + 去完成 CTA(導航 href 或 action) */
const BADGE_GUIDE: Record<
  string,
  { how: string; reward: string; cta?: { label: string; href?: string; action?: 'checkin' } }
> = {
  'app-download': { how: '下載並登入官方 App', reward: '+1,500 mile +NT$150 點數', cta: { label: '下載 App', href: '/' } },
  'enable-push': { how: '開啟推播通知,不錯過新品與專屬優惠', reward: '+600 mile', cta: { label: '前往開啟推播', href: '/account/settings' } },
  'line-link': { how: '綁定 LINE 帳號接收訂單與物流通知', reward: '+500 mile', cta: { label: '前往綁定 LINE', href: '/account/social' } },
  'complete-profile': { how: '填寫身體數據與風格偏好', reward: '+200 mile', cta: { label: '完善個人檔案', href: '/account/body-profile' } },
  register: { how: '註冊成為會員', reward: '+100 mile' },
  'first-purchase': { how: '完成第一筆訂單', reward: '+200 mile', cta: { label: '去逛商品', href: '/shop' } },
  'category-explore': { how: '購買不同大分類的商品', reward: '每跨一個品類 +mile', cta: { label: '逛更多分類', href: '/shop' } },
  review: { how: '為購買過的商品留下評論', reward: '文字 +150 mile、附圖再 +150', cta: { label: '去寫評論', href: '/account/orders' } },
  'favorite-product': { how: '收藏喜歡的商品', reward: '收藏 +50 mile', cta: { label: '去逛商品', href: '/shop' } },
  'favorite-brand': { how: '追蹤喜歡的品牌', reward: '收藏 +50 mile', cta: { label: '去逛品牌', href: '/brands' } },
  'favorite-outfit': { how: '收藏喜歡的穿搭', reward: '收藏 +50 mile', cta: { label: '去逛穿搭', href: '/account/style-wall' } },
  'daily-checkin': { how: '每日到會員中心簽到', reward: '每日 +30 mile(連續加碼)', cta: { label: '立即簽到', action: 'checkin' } },
  referral: { how: '用你的邀請碼成功邀請好友加入', reward: '介紹人 +400 mile', cta: { label: '邀請好友', href: '/account/friends' } },
  'first-try-on': { how: '體驗一次 AI 虛擬試衣', reward: '成就徽章', cta: { label: '去 AI 試衣', href: '/account/try-on' } },
  'milestone-spend': { how: '累積消費達各級里程碑', reward: '達消費里程碑 +mile', cta: { label: '去逛商品', href: '/shop' } },
  diamond: { how: '累積哩程達到最高會員等級', reward: '達最高等級的榮耀徽章' },
}

interface LoyaltyHubProps {
  currentMile: number
  levels: MileLevel[]
  currentLevelName: string
  userId: string
  highestMile?: number
  mileExpiresAt?: string | null
  renewalDueAt?: string | null
  renewedThisWindow?: boolean
  currentTierMinMile?: number
}

export function LoyaltyHub({
  currentMile,
  levels,
  currentLevelName,
  userId,
  highestMile = 0,
  mileExpiresAt = null,
  renewalDueAt = null,
  renewedThisWindow = false,
  currentTierMinMile = 0,
}: LoyaltyHubProps) {
  const [badges, setBadges] = useState<BadgeDef[]>([])
  const [earned, setEarned] = useState<Set<string>>(new Set())
  const [earnedAt, setEarnedAt] = useState<Record<string, string>>({})
  const [checkin, setCheckin] = useState<{ checkedInToday: boolean; streak: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [mile, setMile] = useState(currentMile) // 樂觀更新:簽到即時 +mile
  const [calRefresh, setCalRefresh] = useState(0)
  const [selectedBadge, setSelectedBadge] = useState<BadgeDef | null>(null)
  const [referral, setReferral] = useState<{ code: string; referredCount: number } | null>(null)
  const [claimCode, setClaimCode] = useState('')
  const [claimMsg, setClaimMsg] = useState<string | null>(null)
  const [claimBusy, setClaimBusy] = useState(false)

  useEffect(() => {
    let active = true
    ;(async () => {
      try {
        const [bRes, ubRes, ciRes] = await Promise.all([
          fetch('/api/badges?limit=50&sort=order&depth=0', { credentials: 'include' }),
          fetch(`/api/user-badges?where[user][equals]=${userId}&limit=100&depth=1`, {
            credentials: 'include',
          }),
          fetch('/api/loyalty/check-in', { credentials: 'include' }),
        ])
        if (!active) return
        const b = await bRes.json().catch(() => ({}))
        setBadges(
          (b.docs || [])
            .filter((d: Record<string, unknown>) => d.key !== 'register') // 註冊徽章不入圖鑑(人人皆會員,無鑑別度)
            .map((d: Record<string, unknown>) => ({
            key: String(d.key),
            name: String(d.name),
            lucideIcon: String(d.lucideIcon),
            description: typeof d.description === 'string' ? d.description : '',
            order: typeof d.order === 'number' ? d.order : 0,
          })),
        )
        const ub = await ubRes.json().catch(() => ({}))
        const s = new Set<string>()
        const at: Record<string, string> = {}
        ;(ub.docs || []).forEach((x: Record<string, unknown>) => {
          const bd = x.badge
          const key = bd && typeof bd === 'object' ? (bd as { key?: string }).key : null
          if (key) {
            s.add(key)
            if (typeof x.unlockedAt === 'string') at[key] = x.unlockedAt
          }
        })
        setEarned(s)
        setEarnedAt(at)
        const ci = await ciRes.json().catch(() => ({}))
        if (ci?.success) setCheckin({ checkedInToday: !!ci.checkedInToday, streak: ci.streak ?? 0 })
        // 邀請碼(非阻塞)
        fetch('/api/loyalty/referral', { credentials: 'include' })
          .then((r) => r.json())
          .then((d) => {
            if (d?.success) setReferral({ code: d.code, referredCount: d.referredCount ?? 0 })
          })
          .catch(() => {})
        // App 下載獎勵(native 內開啟即發,後端冪等;+500 mile + NT$150 點數)
        try {
          const isNative =
            typeof window !== 'undefined' &&
            ((window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() ??
              false)
          if (isNative) {
            void fetch('/api/loyalty/award-action', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ event: 'app-download' }),
            }).catch(() => {})
          }
        } catch {
          /* ignore */
        }
      } catch {
        /* 靜默降級 */
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const doCheckIn = async () => {
    if (busy || checkin?.checkedInToday) return
    setBusy(true)
    setMsg(null)
    try {
      const r = await fetch('/api/loyalty/check-in', { method: 'POST', credentials: 'include' })
      const d = await r.json()
      if (d?.success) {
        if (d.alreadyCheckedIn) {
          setMsg('今日已簽到 ✓')
        } else {
          const gained = (d.mileAwarded ?? 0) + (d.bonusMile ?? 0)
          setMile((m) => m + gained) // 樂觀更新:本期哩程立即 +mile
          const bonus = d.bonusMile ? `(含連續加碼 +${d.bonusMile})` : ''
          setMsg(`✓ 簽到成功!+${gained} mile ${bonus}`)
        }
        setCheckin({ checkedInToday: true, streak: d.streak ?? 1 })
        setCalRefresh((n) => n + 1) // 通知月曆刷新(今日格變綠)
      } else {
        setMsg('簽到失敗,請稍後再試')
      }
    } catch {
      setMsg('簽到失敗,請稍後再試')
    } finally {
      setBusy(false)
    }
  }

  const doClaim = async () => {
    if (claimBusy || !claimCode.trim()) return
    setClaimBusy(true)
    setClaimMsg(null)
    try {
      const r = await fetch('/api/loyalty/referral/claim', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: claimCode.trim() }),
      })
      const d = await r.json()
      setClaimMsg(
        d?.success
          ? `領取成功!+${d.refereeMile} mile + 新人券 ${d.couponCode}`
          : d?.error || '領取失敗',
      )
      if (d?.success) setClaimCode('')
    } catch {
      setClaimMsg('領取失敗,請稍後再試')
    } finally {
      setClaimBusy(false)
    }
  }

  const sorted = [...levels].sort((a, b) => a.minMile - b.minMile)
  const next = sorted.find((l) => l.minMile > mile)
  const progress = next && next.minMile > 0 ? Math.min(100, Math.round((mile / next.minMile) * 100)) : 100
  const remaining = next ? Math.max(0, next.minMile - mile) : 0
  const unlockedCount = badges.filter((b) => earned.has(b.key)).length

  const effectiveExpiry = renewedThisWindow ? mileExpiresAt : renewalDueAt
  const expiryDate = effectiveExpiry ? new Date(effectiveExpiry) : null
  const expiryStr =
    expiryDate && !isNaN(expiryDate.getTime())
      ? `${expiryDate.getFullYear()}/${expiryDate.getMonth() + 1}/${expiryDate.getDate()}`
      : null
  const renewalNeed = currentTierMinMile > 0 ? Math.max(0, currentTierMinMile - mile) : 0
  const isMember = currentTierMinMile > 0 || currentLevelName !== '一般會員'
  const peakMile = Math.max(highestMile, mile)

  return (
    <section className="bg-[#FDFBF7] dark:bg-slate-900 rounded-xl border-2 border-slate-900 dark:border-slate-700 shadow-retro p-6 space-y-6 relative overflow-hidden">
      <div className="absolute top-0 left-10 w-8 h-4 bg-teal-200/40 rotate-[-8deg] -translate-y-2 border border-slate-900/10 z-20 pointer-events-none" />

      {/* 哩程 + 等級進度 */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 relative z-10">
        <div>
          <p className="text-xs text-stone-500 font-medium mb-1">本期哩程</p>
          <p className="text-3xl font-extrabold text-[#2f7d74] font-display">
            {mile.toLocaleString()} <span className="text-base font-bold text-stone-400">mile</span>
          </p>
          <p className="text-xs text-stone-500 mt-1">目前等級:{currentLevelName}</p>
          <a href="/account/year-in-review" className="text-xs text-amber-700 hover:underline mt-1 inline-block">
            ✨ 查看我的年度回顧
          </a>
        </div>
        <button
          onClick={doCheckIn}
          disabled={busy || checkin?.checkedInToday}
          className="inline-flex items-center gap-2 px-5 py-3 bg-[#C25A3A] hover:bg-[#a8492e] disabled:opacity-50 disabled:cursor-default text-white text-sm font-bold rounded-xl border-2 border-slate-900 shadow-retro-sm hover:shadow-none hover:translate-x-0.5 hover:translate-y-0.5 transition-all cursor-pointer"
        >
          <CalendarCheck className="w-4 h-4" />
          {checkin?.checkedInToday ? '今日已簽到' : busy ? '簽到中…' : '每日簽到 +30'}
        </button>
      </div>

      {(checkin?.streak ?? 0) > 0 && (
        <p className="flex items-center gap-1 text-xs text-amber-600 -mt-3 relative z-10">
          <Flame className="w-3.5 h-3.5" /> 連續簽到 {checkin?.streak} 天
        </p>
      )}
      {msg && <p className="text-sm text-[#2f7d74] font-medium -mt-3 relative z-10">{msg}</p>}

      {/* 簽到月曆 */}
      <CheckInCalendar refreshSignal={calRefresh} checkedToday={checkin?.checkedInToday ?? false} />

      {/* 階梯成就軌道 */}
      <AchievementTracks />

      {/* 升級進度(會員中心唯一進度條;MemberCard 的已隱藏避免重複)*/}
      {next ? (
        <div className="relative z-10 bg-white/70 dark:bg-slate-800/60 rounded-xl p-4 border-2 border-slate-900/15">
          <div className="flex justify-between items-center mb-2">
            <span className="text-sm font-bold text-slate-900 dark:text-white font-display">升級進度</span>
            <span className="text-base font-extrabold text-[#2f7d74]">{progress}%</span>
          </div>
          <div className="h-4 bg-stone-200 dark:bg-slate-700 rounded-full overflow-hidden border border-slate-900/20 p-0.5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#2f7d74] to-[#C25A3A] transition-all duration-700 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-2 text-sm text-stone-600 dark:text-stone-400">
            還差 <span className="font-bold text-slate-900 dark:text-white">{remaining.toLocaleString()}</span> mile 升級至{' '}
            <span className="font-bold text-[#C25A3A]">{next.name}</span>
            <span className="text-stone-400 ml-1">
              ({mile.toLocaleString()}/{next.minMile.toLocaleString()})
            </span>
          </p>
        </div>
      ) : (
        <div className="relative z-10 text-sm font-bold text-emerald-600">🏆 已達最高等級!</div>
      )}

      {/* 會員資格續會 / 哩程到期 / 歷史最高 */}
      {(isMember || peakMile > 0) && (
        <div className="relative z-10 flex flex-wrap gap-x-6 gap-y-2 text-sm border-t border-slate-900/10 pt-4">
          {isMember && expiryStr && (
            <div>
              <span className="text-stone-500">會員資格至 </span>
              <span className="font-bold text-slate-900 dark:text-white">{expiryStr}</span>
              <span className="text-stone-400 text-xs ml-1">· 消費即可延長</span>
            </div>
          )}
          {isMember && !renewedThisWindow && renewalNeed > 0 && (
            <div>
              <span className="text-stone-500">本期續會還差 </span>
              <span className="font-bold text-[#C25A3A]">{renewalNeed.toLocaleString()}</span>
              <span className="text-stone-500"> mile</span>
            </div>
          )}
          {peakMile > 0 && (
            <div>
              <span className="text-stone-500">歷史最高 </span>
              <span className="font-bold text-[#2f7d74]">{peakMile.toLocaleString()}</span>
              <span className="text-stone-500"> mile</span>
            </div>
          )}
        </div>
      )}

      {/* 徽章圖鑑 */}
      <div className="relative z-10">
        <div className="flex items-center gap-2 mb-4">
          <Trophy className="w-5 h-5 text-amber-600" />
          <h3 className="font-bold text-slate-900 dark:text-white font-display">徽章圖鑑</h3>
          <span className="text-xs text-stone-400">
            {unlockedCount}/{badges.length}
          </span>
        </div>
        {badges.length === 0 ? (
          <p className="text-sm text-stone-400">載入中…</p>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-4">
            {badges.map((b) => (
              <button
                key={b.key}
                type="button"
                onClick={() => setSelectedBadge(b)}
                className="cursor-pointer transition-transform hover:-translate-y-0.5"
              >
                <JourneyBadge
                  icon={b.lucideIcon}
                  name={b.name}
                  unlocked={earned.has(b.key)}
                  size={96}
                />
              </button>
            ))}
          </div>
        )}
        <p className="text-[11px] text-stone-400 mt-2">點任一徽章看達成方式與獎勵</p>
      </div>

      {/* 邀請好友 */}
      <div className="relative z-10 border-t border-slate-900/10 pt-5">
        <h3 className="font-bold text-slate-900 dark:text-white font-display mb-3">邀請好友</h3>
        {referral && (
          <div className="flex flex-wrap items-center gap-3 mb-3">
            <span className="text-sm text-stone-500">你的邀請碼:</span>
            <code className="px-3 py-1.5 bg-stone-100 dark:bg-slate-800 rounded-lg border border-slate-900/10 font-mono font-bold tracking-widest text-[#2f7d74]">
              {referral.code}
            </code>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(referral.code).catch(() => {})
                setClaimMsg('已複製邀請碼')
              }}
              className="text-xs text-amber-700 hover:underline cursor-pointer"
            >
              複製
            </button>
            <span className="text-xs text-stone-400">已成功介紹 {referral.referredCount} 位</span>
          </div>
        )}
        <p className="text-xs text-stone-500 mb-2">介紹好友:對方+250 mile與新人券、你+400 mile</p>
        <div className="flex flex-wrap gap-2">
          <input
            value={claimCode}
            onChange={(e) => setClaimCode(e.target.value.toUpperCase())}
            placeholder="輸入好友邀請碼"
            className="w-40 border border-stone-300 rounded-lg px-3 py-2 text-sm font-mono uppercase"
          />
          <button
            onClick={doClaim}
            disabled={claimBusy || !claimCode.trim()}
            className="px-4 py-2 bg-[#2f7d74] hover:bg-[#266860] disabled:opacity-50 text-white text-sm font-bold rounded-lg border-2 border-slate-900 shadow-retro-sm cursor-pointer"
          >
            {claimBusy ? '領取中…' : '領取'}
          </button>
        </div>
        {claimMsg && <p className="text-sm text-[#2f7d74] mt-2">{claimMsg}</p>}
      </div>

      {/* 徽章引導彈窗 */}
      {selectedBadge &&
        (() => {
          const guide = BADGE_GUIDE[selectedBadge.key]
          const isUnlocked = earned.has(selectedBadge.key)
          const date = earnedAt[selectedBadge.key]
          const dstr = date ? new Date(date) : null
          return (
            <div
              className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
              onClick={() => setSelectedBadge(null)}
            >
              <div
                className="bg-[#FDFBF7] dark:bg-slate-900 rounded-2xl border-2 border-slate-900 shadow-retro max-w-sm w-full p-5 relative"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={() => setSelectedBadge(null)}
                  className="absolute top-3 right-3 text-stone-400 hover:text-stone-600 cursor-pointer"
                  aria-label="關閉"
                >
                  <X className="w-5 h-5" />
                </button>
                <div className="flex flex-col items-center text-center">
                  <JourneyBadge
                    icon={selectedBadge.lucideIcon}
                    name={selectedBadge.name}
                    unlocked={isUnlocked}
                    size={96}
                  />
                  <h3 className="text-lg font-extrabold font-display mt-2">{selectedBadge.name}</h3>
                  {(selectedBadge.description || guide?.how) && (
                    <p className="text-sm text-stone-600 dark:text-stone-300 mt-1">
                      達成方式:{selectedBadge.description || guide?.how}
                    </p>
                  )}
                  {guide?.reward && (
                    <p className="text-sm font-bold text-[#C25A3A] mt-2">獎勵:{guide.reward}</p>
                  )}
                  <div className="mt-3">
                    {isUnlocked ? (
                      <span className="text-sm text-emerald-600 font-bold">
                        ✓ 已解鎖
                        {dstr && !isNaN(dstr.getTime())
                          ? ` · ${dstr.getFullYear()}/${dstr.getMonth() + 1}/${dstr.getDate()}`
                          : ''}
                      </span>
                    ) : (
                      <span className="text-sm text-stone-400">尚未解鎖</span>
                    )}
                  </div>
                  {!isUnlocked &&
                    guide?.cta &&
                    (guide.cta.action === 'checkin' ? (
                      <button
                        onClick={() => {
                          setSelectedBadge(null)
                          void doCheckIn()
                        }}
                        className="mt-4 w-full py-2.5 bg-[#C25A3A] hover:bg-[#a8492e] text-white font-bold rounded-xl border-2 border-slate-900 cursor-pointer"
                      >
                        {guide.cta.label}
                      </button>
                    ) : (
                      <a
                        href={guide.cta.href}
                        className="mt-4 w-full block py-2.5 bg-[#2f7d74] hover:bg-[#266860] text-white font-bold rounded-xl border-2 border-slate-900 text-center"
                      >
                        {guide.cta.label} →
                      </a>
                    ))}
                </div>
              </div>
            </div>
          )
        })()}
    </section>
  )
}
