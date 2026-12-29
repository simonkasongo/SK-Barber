import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { api } from '../../lib/api'
import { fmtPrice } from '../../lib/format'

interface S { total: number; confirmed: number; completed: number; cancelled: number; noShow: number; topServices: { name: string; count: number; revenue: number }[]; revenueByMonth: { month: string; booked: number; collected: number }[] }
interface L { id: number; reference: string; action: string; details: string; created_at: string }

export default function Stats() {
  const [from, setFrom] = useState(''); const [to, setTo] = useState('')
  const [s, setS] = useState<S | null>(null)
  const [logs, setLogs] = useState<L[]>([])
  useEffect(() => { api<S>(`/admin/stats?from=${from}&to=${to}`).then(setS) }, [from, to])
  useEffect(() => { api<L[]>('/admin/logs').then(setLogs) }, [])
  if (!s) return <p className="text-neutral-400">Chargement…</p>
  const cards: [string, number][] = [['Total réservations', s.total], ['Confirmés', s.confirmed], ['Terminés', s.completed], ['Annulés', s.cancelled], ['Absents', s.noShow]]
  const max = Math.max(1, ...s.topServices.map((t) => t.count))
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl">Historique et statistiques</h1>
        <a className="btn-gold btn-sm" href="/api/admin/export.csv"><Download size={16} /> Exporter en CSV</a>
      </div>
      <div className="flex flex-wrap gap-2 text-sm"><label>Du <input type="date" className="input !inline-block !w-auto !py-1.5" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label>Au <input type="date" className="input !inline-block !w-auto !py-1.5" value={to} onChange={(e) => setTo(e.target.value)} /></label></div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{cards.map(([k, v]) => <div key={k} className="card !p-4"><div className="text-xs text-neutral-400">{k}</div><div className="text-2xl font-bold text-gold">{v}</div></div>)}</div>
      <section className="card"><h2 className="mb-3 font-semibold">Prestations les plus réservées</h2>
        {s.topServices.length === 0 ? <p className="text-neutral-400">Aucune donnée.</p> : s.topServices.map((t) => (
          <div key={t.name} className="mb-2"><div className="flex justify-between text-sm"><span>{t.name}</span><span className="text-neutral-400">{t.count} · {fmtPrice(t.revenue)}</span></div><div className="h-2 rounded bg-white/10"><div className="h-2 rounded bg-gold" style={{ width: `${(t.count / max) * 100}%` }} /></div></div>
        ))}
      </section>
      <section className="card overflow-x-auto"><h2 className="mb-3 font-semibold">Revenus par mois</h2>
        <table className="w-full text-sm"><thead className="text-left text-neutral-400"><tr><th className="py-1">Mois</th><th>Réservé</th><th>Encaissé</th></tr></thead>
          <tbody>{s.revenueByMonth.map((r) => <tr key={r.month} className="border-t border-line"><td className="py-1.5">{r.month}</td><td>{fmtPrice(r.booked)}</td><td>{fmtPrice(r.collected)}</td></tr>)}</tbody></table>
      </section>
      <section className="card"><h2 className="mb-3 font-semibold">Journal des réservations</h2>
        <ul className="max-h-80 divide-y divide-line overflow-auto text-sm">{logs.map((l) => <li key={l.id} className="py-1.5"><span className="text-neutral-500">{l.created_at}</span> · <b>{l.reference}</b> · {l.action} <span className="text-neutral-400">{l.details}</span></li>)}</ul>
      </section>
    </div>
  )
}
