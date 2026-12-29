import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { api } from '../lib/api'
import { isoDate, pad, todayMontreal } from '../lib/format'

interface Day { date: string; open: boolean }

export default function MonthCalendar({ value, onSelect }: { value: string | null; onSelect: (d: string) => void }) {
  const today = todayMontreal()
  const [ty, tm] = today.split('-').map(Number)
  const [view, setView] = useState({ y: ty, m: tm })
  const [days, setDays] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setError('')
    api<Day[]>(`/public/month?month=${view.y}-${pad(view.m)}`)
      .then((r) => alive && setDays(Object.fromEntries(r.map((d) => [d.date, d.open]))))
      .catch((e) => alive && setError(e.message))
    return () => { alive = false }
  }, [view])

  const first = new Date(Date.UTC(view.y, view.m - 1, 1)).getUTCDay()
  const count = new Date(Date.UTC(view.y, view.m, 0)).getUTCDate()
  const title = new Intl.DateTimeFormat('fr-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(view.y, view.m - 1, 1)))
  const canPrev = view.y > ty || (view.y === ty && view.m > tm)
  const move = (n: number) => setView(({ y, m }) => { const t = y * 12 + (m - 1) + n; return { y: Math.floor(t / 12), m: (t % 12) + 1 } })

  return (
    <div className="card">
      <div className="mb-3 flex items-center justify-between">
        <button className="btn-ghost btn-sm" disabled={!canPrev} onClick={() => move(-1)} aria-label="Mois précédent"><ChevronLeft size={18} /></button>
        <h3 className="font-display text-lg capitalize">{title}</h3>
        <button className="btn-ghost btn-sm" onClick={() => move(1)} aria-label="Mois suivant"><ChevronRight size={18} /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-neutral-500">
        {['D', 'L', 'M', 'M', 'J', 'V', 'S'].map((d, i) => <div key={i} className="py-1">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {Array.from({ length: first }).map((_, i) => <div key={'e' + i} />)}
        {Array.from({ length: count }, (_, i) => i + 1).map((d) => {
          const date = isoDate(view.y, view.m, d)
          const enabled = date >= today && days[date] === true
          const sel = value === date
          return (
            <button key={d} disabled={!enabled} onClick={() => onSelect(date)}
              className={`aspect-square rounded-xl text-sm transition ${sel ? 'bg-gold font-bold text-ink' : enabled ? 'bg-white/5 hover:bg-gold/20' : 'text-neutral-700'} ${date === today && !sel ? 'ring-1 ring-gold/50' : ''}`}>
              {d}
            </button>
          )
        })}
      </div>
      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
    </div>
  )
}
