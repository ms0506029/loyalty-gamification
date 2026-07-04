'use client'

/**
 * 商品頁社群證明:「N 位好友也有這件 / 在願望清單」。
 * 自動載入(登入會員 + 有 opt-in 好友才顯示);無資料則不渲染,不佔版面。
 */
import { useEffect, useState } from 'react'
import { Users, Heart } from 'lucide-react'

interface Friend {
  id: string
  name: string
  avatar?: string
}

export function FriendsWhoOwn({ productId }: { productId: string }) {
  const [owners, setOwners] = useState<Friend[]>([])
  const [wishers, setWishers] = useState<Friend[]>([])

  useEffect(() => {
    let active = true
    fetch(`/api/products/${productId}/friends-social`, { credentials: 'include' })
      .then((r) => r.json())
      .then((d) => {
        if (!active || !d?.success) return
        setOwners(d.owners || [])
        setWishers(d.wishers || [])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [productId])

  if (owners.length === 0 && wishers.length === 0) return null

  const Avatars = ({ list }: { list: Friend[] }) => (
    <span className="inline-flex -space-x-2 align-middle mr-2">
      {list.slice(0, 4).map((f) =>
        f.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={f.id}
            src={f.avatar}
            alt={f.name}
            title={f.name}
            className="w-6 h-6 rounded-full object-cover border-2 border-white"
          />
        ) : (
          <span
            key={f.id}
            title={f.name}
            className="w-6 h-6 rounded-full bg-[#2f7d74] text-white text-[10px] font-bold flex items-center justify-center border-2 border-white"
          >
            {f.name.slice(0, 1)}
          </span>
        ),
      )}
    </span>
  )

  return (
    <div className="rounded-xl border-2 border-slate-900/15 bg-[#FDFBF7] dark:bg-slate-900 p-3 space-y-2 text-sm">
      {owners.length > 0 && (
        <div className="flex items-center">
          <Users className="w-4 h-4 text-[#2f7d74] mr-2 shrink-0" />
          <Avatars list={owners} />
          <span className="text-slate-700 dark:text-stone-300">
            <span className="font-bold">{owners.length}</span> 位好友也有這件
          </span>
        </div>
      )}
      {wishers.length > 0 && (
        <div className="flex items-center">
          <Heart className="w-4 h-4 text-[#C25A3A] mr-2 shrink-0" />
          <Avatars list={wishers} />
          <span className="text-slate-700 dark:text-stone-300">
            <span className="font-bold">{wishers.length}</span> 位好友加入願望清單
          </span>
        </div>
      )}
    </div>
  )
}
