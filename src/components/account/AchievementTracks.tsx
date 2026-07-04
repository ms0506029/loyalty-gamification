'use client'

/**
 * 成就軌道收合列 — 階梯式累加成就(消費/簽到/件數/會員階級)
 * 每軌道一行:圖示+名稱+★階段+進度條+還差多少;點開展開全階梯。
 */
import { useEffect, useState } from 'react'
import * as Lucide from 'lucide-react'
import { ChevronDown, Trophy } from 'lucide-react'

interface Tier {
  level: number
  threshold: number
  label: string
  mileReward: number
  reached: boolean
}
interface Track {
  key: string
  name: string
  lucideIcon: string
  unit: string
  value: number
  currentLevel: number
  totalLevels: number
  nextThreshold: number | null
  nextLabel: string | null
  progressPct: number
  tiers: Tier[]
}

function Icon({ name, className }: { name: string; className?: string }) {
  const map = name
    .split('-')
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join('')
  const C = (Lucide as unknown as Record<string, React.ComponentType<{ className?: string }>>)[map]
  return C ? <C className={className} /> : <Trophy className={className} />
}

export function AchievementTracks() {
  const [tracks, setTracks] = useState<Track[]>([])
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    fetch('/api/loyalty/achievements', { credentials: 'include' })
      .then((r) => r.json())
      .then((d) => {
        if (active && d?.success) setTracks(d.tracks)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  if (tracks.length === 0) return null

  return (
    <div className="relative z-10">
      <div className="flex items-center gap-2 mb-3">
        <Trophy className="w-5 h-5 text-amber-600" />
        <h3 className="font-bold text-slate-900 dark:text-white font-display">成就軌道</h3>
      </div>
      <div className="space-y-2">
        {tracks.map((t) => {
          const need =
            t.nextThreshold != null ? Math.max(0, t.nextThreshold - t.value) : 0
          const isOpen = open === t.key
          return (
            <div
              key={t.key}
              className="bg-white/70 dark:bg-slate-800/60 rounded-xl border-2 border-slate-900/15 overflow-hidden"
            >
              <button
                onClick={() => setOpen(isOpen ? null : t.key)}
                className="w-full flex items-center gap-3 p-3 text-left cursor-pointer"
              >
                <div className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/40 border border-slate-900/20 flex items-center justify-center shrink-0">
                  <Icon name={t.lucideIcon} className="w-5 h-5 text-amber-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                      {t.name}
                    </span>
                    <span className="text-xs text-amber-600 font-bold shrink-0">
                      {'★'.repeat(t.currentLevel)}
                      <span className="text-stone-300">
                        {'☆'.repeat(t.totalLevels - t.currentLevel)}
                      </span>
                    </span>
                  </div>
                  <div className="h-2 bg-stone-200 dark:bg-slate-700 rounded-full overflow-hidden border border-slate-900/10 mt-1.5">
                    <div
                      className="h-full bg-gradient-to-r from-[#2f7d74] to-[#C25A3A] rounded-full transition-all"
                      style={{ width: `${t.progressPct}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-stone-500 mt-1">
                    {t.nextLabel
                      ? `還差 ${t.unit === 'NT$' ? 'NT$' : ''}${need.toLocaleString()}${t.unit === 'NT$' ? '' : ` ${t.unit}`} 達「${t.nextLabel}」`
                      : '已達最高階 🏆'}
                  </p>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-stone-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {isOpen && (
                <div className="px-3 pb-3 pt-1 space-y-1.5 border-t border-slate-900/10">
                  {t.tiers.map((tier) => (
                    <div
                      key={tier.level}
                      className="flex items-center justify-between text-xs"
                    >
                      <span
                        className={
                          tier.reached
                            ? 'font-bold text-[#2f7d74]'
                            : 'text-stone-400'
                        }
                      >
                        {tier.reached ? '✓' : '○'} {tier.label}
                      </span>
                      <span className="text-stone-400">+{tier.mileReward} mile</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
