import { useEffect, useState } from 'react'
import { Lock, Trash2, Unlock } from 'lucide-react'
import { api } from '../../lib/api'
import { DAYS, fmtDate, fmtRange, fmtTime, todayMontreal } from '../../lib/format'

interface H { weekday: number; isOpen: boolean; openTime: string; closeTime: string }
interface Blk { id: number; date: string; startTime: string; endTime: string; reason: string }
interface DaySlot { time: string; state: 'free' | 'booked' | 'blocked' | 'past'; appointment: { firstName: string; service: string } | null; blockId: number | null }

const HOURS = Array.from({ length: 25 }, (_, i) => `${String(i).padStart(2, '0')}:00`)

export default function Availability() {
  const [hours, setHours] = useState<H[]>([])
  const [blocks, setBlocks] = useState<Blk[]>([])
  const [day, setDay] = useState(todayMontreal())
  const [slots, setSlots] = useState<DaySlot[]>([])
  const [from, setFrom] = useState(todayMontreal()); const [to, setTo] = useState(todayMontreal())
  const [reason, setReason] = useState('')
  const [msg, setMsg] = useState(''); const [error, setError] = useState('')

  const loadBlocks = () => api<Blk[]>('/admin/blocks').then(setBlocks)
  const loadDay = () => api<DaySlot[]>('/admin/day?date=' + day).then(setSlots).catch((e) => setError(e.message))
  useEffect(() => { api<H[]>('/admin/hours').then(setHours); loadBlocks() }, [])
  useEffect(() => { loadDay() }, [day])

  const run = async (fn: () => Promise<unknown>, ok = '') => { setError(''); setMsg(''); try { await fn(); setMsg(ok); loadBlocks(); loadDay() } catch (e: any) { setError(e.message) } }
  const upd = (i: number, p: Partial<H>) => setHours(hours.map((h, j) => (j === i ? { ...h, ...p } : h)))

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl">Disponibilités</h1>
      {error && <p role="alert" className="rounded-lg bg-red-500/10 p-2 text-sm text-red-300">{error}</p>}
      {msg && <p className="rounded-lg bg-emerald-500/10 p-2 text-sm text-emerald-300">{msg}</p>}

      <section className="card space-y-2">
        <h2 className="font-semibold">Horaires habituels</h2>
        <p className="text-sm text-neutral-400">Fuseau : Montréal. « 00 h 00 » de fermeture = minuit. Modifier les horaires ne supprime aucune réservation existante.</p>
        {hours.map((h, i) => (
          <div key={h.weekday} className="flex flex-wrap items-center gap-2">
            <label className="flex w-32 items-center gap-2"><input type="checkbox" checked={h.isOpen} onChange={(e) => upd(i, { isOpen: e.target.checked })} />{DAYS[h.weekday]}</label>
            <select disabled={!h.isOpen} className="input !w-auto !py-1.5" value={h.openTime} onChange={(e) => upd(i, { openTime: e.target.value })}>{HOURS.slice(0, 24).map((t) => <option key={t} value={t}>{fmtTime(t)}</option>)}</select>
            <span>→</span>
            <select disabled={!h.isOpen} className="input !w-auto !py-1.5" value={h.closeTime} onChange={(e) => upd(i, { closeTime: e.target.value })}>{HOURS.slice(1).map((t) => <option key={t} value={t}>{fmtTime(t)}</option>)}</select>
          </div>
        ))}
        <button className="btn-gold btn-sm" onClick={() => run(() => api('/admin/hours', { method: 'PUT', body: hours }), 'Horaires enregistrés.')}>Enregistrer les horaires</button>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Fermer une journée / une période</h2>
        <div className="flex flex-wrap items-end gap-2">
          <div><label className="label">Du</label><input type="date" className="input !py-1.5" value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value) }} /></div>
          <div><label className="label">Au</label><input type="date" className="input !py-1.5" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="min-w-32 flex-1"><label className="label">Motif (facultatif)</label><input className="input !py-1.5" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <button className="btn-gold btn-sm" onClick={() => run(() => api('/admin/blocks', { method: 'POST', body: { date: from, endDate: to, startTime: '00:00', endTime: '24:00', reason } }), 'Période fermée.')}>Fermer</button>
        </div>
        <ul className="divide-y divide-line text-sm">
          {blocks.length === 0 && <li className="py-2 text-neutral-400">Aucune indisponibilité à venir.</li>}
          {blocks.map((b) => (
            <li key={b.id} className="flex items-center justify-between py-2">
              <span>{fmtDate(b.date)} · {b.startTime === '00:00' && b.endTime === '24:00' ? 'Journée entière' : `${fmtTime(b.startTime)}–${fmtTime(b.endTime)}`} {b.reason && <span className="text-neutral-500">· {b.reason}</span>}</span>
              <button aria-label="Retirer" onClick={() => run(() => api('/admin/blocks/' + b.id, { method: 'DELETE' }))}><Trash2 size={16} className="text-red-300" /></button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Créneaux du jour</h2>
        <input type="date" className="input !w-auto" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        {slots.length === 0 ? <p className="text-neutral-400">Salon fermé ce jour.</p> : (
          <div className="grid gap-2 sm:grid-cols-2">
            {slots.map((s) => (
              <div key={s.time} className={`flex items-center justify-between rounded-xl border p-3 text-sm ${s.state === 'booked' ? 'border-emerald-500/40 bg-emerald-500/10' : s.state === 'blocked' ? 'border-red-500/40 bg-red-500/10' : 'border-line'} ${s.state === 'past' ? 'opacity-40' : ''}`}>
                <span><b>{fmtRange(s.time)}</b> <span className="text-neutral-400">{s.state === 'booked' ? `· ${s.appointment?.firstName} (${s.appointment?.service})` : s.state === 'blocked' ? '· Bloqué' : s.state === 'past' ? '· Passé' : '· Libre'}</span></span>
                {s.state === 'free' && <button className="btn-ghost btn-sm" onClick={() => run(() => api('/admin/blocks', { method: 'POST', body: { date: day, startTime: s.time, endTime: `${String(Number(s.time.slice(0, 2)) + 1).padStart(2, '0')}:00`, reason: 'Créneau bloqué' } }))}><Lock size={14} /> Bloquer</button>}
                {s.state === 'blocked' && <button className="btn-ghost btn-sm" onClick={() => run(() => api('/admin/blocks/' + s.blockId, { method: 'DELETE' }))}><Unlock size={14} /> Débloquer</button>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
