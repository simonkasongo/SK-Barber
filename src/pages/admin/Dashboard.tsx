import { useEffect, useState } from 'react'
import { api, Appt } from '../../lib/api'
import { fmtDate, fmtPrice, fmtTime } from '../../lib/format'

interface D { today: number; upcoming: number; cancelled: number; clients: number; revenueBooked: number; revenueCollected: number; next: Appt[] }

export default function Dashboard() {
  const [d, setD] = useState<D | null>(null)
  const load = () => api<D>('/admin/dashboard').then(setD).catch(() => {})
  useEffect(() => { load(); window.addEventListener('skb-refresh', load); return () => window.removeEventListener('skb-refresh', load) }, [])
  if (!d) return <p className="text-neutral-400">Chargement…</p>
  const cards: [string, string | number][] = [
    ["RDV aujourd'hui", d.today], ['RDV à venir', d.upcoming], ['RDV annulés', d.cancelled], ['Clients', d.clients],
    ['Revenus réservés (à venir)', fmtPrice(d.revenueBooked)], ['Revenus encaissés (terminés)', fmtPrice(d.revenueCollected)],
  ]
  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl">Tableau de bord</h1>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {cards.map(([k, v]) => <div key={k} className="card"><div className="text-sm text-neutral-400">{k}</div><div className="mt-1 text-2xl font-bold text-gold">{v}</div></div>)}
      </div>
      <section className="card">
        <h2 className="mb-3 font-semibold">Prochains rendez-vous</h2>
        {d.next.length === 0 ? <p className="text-neutral-400">Aucun rendez-vous à venir.</p> : (
          <ul className="divide-y divide-line">
            {d.next.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><b>{a.firstName}</b> <span className="text-neutral-400">· {a.service}</span></span>
                <span className="text-sm text-neutral-300">{fmtDate(a.date)} · {fmtTime(a.startTime)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
