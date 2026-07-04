'use client'

/**
 * JourneyBadge — 復古旅行貼紙風徽章(概念 J)
 * 視覺母版見 badge-assets/journey-badge-master.html。圖示用 lucide-react。
 * 已解鎖=滿色仿舊印;未解鎖=灰階。
 */

import {
  UserPlus,
  UserCheck,
  Smartphone,
  Bell,
  MessageCircle,
  ShoppingBag,
  Compass,
  Star,
  Heart,
  Bookmark,
  Shirt,
  CalendarCheck,
  Users,
  Sparkles,
  Award,
  Crown,
  type LucideIcon,
} from 'lucide-react'

const ICON_MAP: Record<string, LucideIcon> = {
  'user-plus': UserPlus,
  'user-check': UserCheck,
  smartphone: Smartphone,
  bell: Bell,
  'message-circle': MessageCircle,
  'shopping-bag': ShoppingBag,
  compass: Compass,
  star: Star,
  heart: Heart,
  bookmark: Bookmark,
  shirt: Shirt,
  'calendar-check': CalendarCheck,
  users: Users,
  sparkles: Sparkles,
  award: Award,
  crown: Crown,
}

interface JourneyBadgeProps {
  icon: string
  name: string
  unlocked: boolean
  size?: number
}

export function JourneyBadge({ icon, name, unlocked, size = 104 }: JourneyBadgeProps) {
  const Icon = ICON_MAP[icon] ?? Star
  const teal = unlocked ? '#2f7d74' : '#a9a39a'
  const orange = unlocked ? '#C25A3A' : '#8f8a81'
  const cream = unlocked ? '#F3EAD4' : '#EDE7DA'
  const ribbonDark = unlocked ? '#9c4126' : '#7a756c'

  const rays = Array.from({ length: 36 }).map((_, i) => {
    const a = (i / 36) * 2 * Math.PI
    return (
      <line
        key={i}
        x1="75"
        y1="73"
        x2={(75 + 64 * Math.cos(a)).toFixed(1)}
        y2={(73 + 64 * Math.sin(a)).toFixed(1)}
        stroke="#C9A24A"
        strokeWidth="3"
        opacity="0.18"
      />
    )
  })

  return (
    <div className="flex flex-col items-center text-center" style={{ width: size }}>
      <div className="relative" style={{ width: size, height: size }}>
        <svg
          viewBox="0 0 150 150"
          width={size}
          height={size}
          style={{ filter: unlocked ? 'drop-shadow(3px 3px 0 rgba(28,25,23,.15))' : 'none' }}
          aria-hidden="true"
        >
          <circle cx="75" cy="73" r="64" fill="#E6D7B0" />
          {rays}
          <circle cx="75" cy="73" r="56" fill={cream} stroke={teal} strokeWidth="3" />
          <circle cx="75" cy="73" r="50" fill="none" stroke={orange} strokeWidth="1" strokeDasharray="1 3" />
          <path d="M22 86 h106 v16 h-106 z" fill={orange} />
          <path d="M22 86 l-7 8 7 8 z M128 86 l7 8 -7 8 z" fill={ribbonDark} />
          <text
            x="75"
            y="98"
            textAnchor="middle"
            fontSize="9.5"
            letterSpacing="1.8"
            fill={cream}
            fontWeight="800"
          >
            TAKE ME JAPAN
          </text>
        </svg>
        <div
          className="absolute inset-0 flex items-center justify-center"
          style={{ paddingBottom: size * 0.13 }}
        >
          <Icon size={Math.round(size * 0.3)} color={teal} strokeWidth={2} />
        </div>
      </div>
      <span className={`mt-2 text-xs font-bold ${unlocked ? 'text-stone-700' : 'text-stone-400'}`}>
        {name}
      </span>
      <span className="text-[10px] text-stone-400">{unlocked ? '✓ 已解鎖' : '· 未解鎖'}</span>
    </div>
  )
}
