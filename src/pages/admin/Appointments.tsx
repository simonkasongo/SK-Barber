import { useCallback, useEffect, useState } from 'react'
import { Ban, CalendarDays, MessageSquare, List, Pencil, Plus, Search, XCircle, ChevronLeft, ChevronRight } from 'lucide-react'
import Modal from '../../components/Modal'
import { api, Appt, fmtDuration, Service } from '../../lib/api'
import { addDays, fmtDate, fmtPrice, fmtRange, fmtTime, pad, STATUS, todayMontreal } from '../../lib/format'

type Range = 'jour' | 'semaine' | 'mois' | 'tous'

function rangeOf(r: Range, ref: string): { from?: string; to?: string } {
  if (r === 'tous') return {}
  if (r === 'jour') return { from: ref, to: ref }
  if (r === 'semaine') { const dow = new Date(ref + 'T12:00:00Z').getUTCDay(); const s = addDays(ref, -dow); return { from: s, to: addDays(s, 6) } }
  const [y, m] = ref.split('-').map(Number)
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}` }
}
function shift(r: Range, ref: string, dir: number) {
  if (r === 'jour') return addDays(ref, dir)
  if (r === 'semaine') return addDays(ref, 7 * dir)
  const d = new Date(ref + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + dir, 1); return d.toISOString().slice(0, 10)
}

export default function Appointments() {
  const [range, setRange] = useState<Range>('semaine')
  const [ref, setRef] = useState(todayMontreal())
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [view, setView] = useState<'liste' | 'calendrier'>('liste')
  const [rows, setRows] = useState<Appt[]>([])
  const [edit, setEdit] = useState<Appt | 'new' | null>(null)
  const [smsOf, setSmsOf] = useState<Appt | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    const { from, to } = rangeOf(view === 'calendrier' ? 'mois' : range, ref)
    const p = new URLSearchParams()
    if (from) p.set('from', from); if (to) p.set('to', to); if (status) p.set('status', status); if (q) p.set('q', q)
    api<Appt[]>('/admin/appointments?' + p).then(setRows).catch((e) => setError(e.message))
  }, [range, ref, status, q, view])
  useEffect(() => { load(); window.addEventListener('skb-refresh', load); return () => window.removeEventListener('skb-refresh', load) }, [load])

  const cancel = async (a: Appt) => {
    if (!confirm(`Annuler le rendez-vous de ${a.firstName} (${fmtDate(a.date)} ${fmtTime(a.startTime)}) ?`)) return
    try { await api(`/admin/appointments/${a.id}/cancel`, { method: 'POST', body: {} }); load() } catch (e: any) { setError(e.message) }
  }
  const setSt = async (a: Appt, s: string) => { try { await api(`/admin/appointments/${a.id}`, { method: 'PATCH', body: { status: s } }); load() } catch (e: any) { setError(e.message) } }
  /** Message à envoyer au client par SMS (§6) : récapitulatif + référence + accès à « Mes RDV ». */
  const smsText = (a: Appt) => `SK Barber — RDV confirmé le ${fmtDate(a.date)} à ${fmtTime(a.startTime)} (${a.service}, ${fmtPrice(a.price)}). Réf. ${a.reference}. Pour modifier ou annuler : ${location.origin}/mes-rdv`

  const monthCounts = rows.reduce<Record<string, number>>((m, a) => { if (a.status !== 'cancelled') m[a.date] = (m[a.date] ?? 0) + 1; return m }, {})
  const [y, m] = ref.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const { from, to } = rangeOf(range, ref)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl">Rendez-vous</h1>
        <button className="btn-gold btn-sm" onClick={() => setEdit('new')}><Plus size={16} /> Ajouter</button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-500/10 p-2 text-sm text-red-300" onClick={() => setError('')}>{error}</p>}
      <div className="card flex flex-wrap items-center gap-2">
        <div className="flex overflow-hidden rounded-lg border border-line">
          {(['jour', 'semaine', 'mois', 'tous'] as Range[]).map((r) => <button key={r} onClick={() => { setRange(r); setView('liste') }} className={`px-3 py-1.5 text-sm capitalize ${range === r && view === 'liste' ? 'bg-gold text-ink' : ''}`}>{r === 'jour' ? 'Jour' : r}</button>)}
        </div>
        <button className={`btn-ghost btn-sm ${view === 'calendrier' ? 'border-gold text-gold' : ''}`} onClick={() => setView(view === 'liste' ? 'calendrier' : 'liste')}>{view === 'liste' ? <><CalendarDays size={16} /> Calendrier</> : <><List size={16} /> Liste</>}</button>
        {(range !== 'tous' || view === 'calendrier') && (
          <span className="flex items-center gap-1">
            <button className="btn-ghost btn-sm" onClick={() => setRef(shift(view === 'calendrier' ? 'mois' : range, ref, -1))}><ChevronLeft size={16} /></button>
            <input type="date" className="input !w-auto !py-1.5 text-sm" value={ref} onChange={(e) => e.target.value && setRef(e.target.value)} />
            <button className="btn-ghost btn-sm" onClick={() => setRef(shift(view === 'calendrier' ? 'mois' : range, ref, 1))}><ChevronRight size={16} /></button>
          </span>
        )}
        <select className="input !w-auto !py-1.5 text-sm" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous les statuts</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <div className="relative flex-1 min-w-40"><Search size={16} className="absolute left-3 top-2.5 text-neutral-500" /><input className="input !py-1.5 !pl-9 text-sm" placeholder="Nom, téléphone, référence" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>

      {view === 'calendrier' ? (
        <div className="card">
          <h2 className="mb-2 text-center font-semibold capitalize">{new Intl.DateTimeFormat('fr-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)))}</h2>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-neutral-500">{['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'].map((d) => <div key={d}>{d}</div>)}</div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {Array.from({ length: first }).map((_, i) => <div key={i} />)}
            {Array.from({ length: count }, (_, i) => i + 1).map((d) => {
              const date = `${y}-${pad(m)}-${pad(d)}`, n = monthCounts[date] ?? 0
              return <button key={d} onClick={() => { setRef(date); setRange('jour'); setView('liste') }} className={`aspect-square rounded-lg p-1 text-sm ${n ? 'bg-gold/15 text-gold' : 'bg-white/5'} ${date === todayMontreal() ? 'ring-1 ring-gold' : ''}`}>{d}{n > 0 && <div className="text-[10px] font-bold">{n} RDV</div>}</button>
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {range !== 'tous' && from && <p className="text-sm text-neutral-400">{from === to ? fmtDate(from) : `${fmtDate(from!)} → ${fmtDate(to!)}`}</p>}
          {rows.length === 0 && <p className="card text-neutral-400">Aucun rendez-vous.</p>}
          {rows.map((a) => (
            <div key={a.id} className="card flex flex-wrap items-center justify-between gap-3 !p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2"><b>{a.firstName}</b>{a.clientArchived && <span className="rounded-full bg-neutral-500/20 px-2 py-0.5 text-xs text-neutral-300">Client archivé</span>}{a.clientBlocked && <span className="flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-xs text-red-300"><Ban size={12} /> Bloqué</span>}<span className={`rounded-full px-2 py-0.5 text-xs ${STATUS[a.status].cls}`}>{STATUS[a.status].label}</span><span className="text-xs text-neutral-500">{a.reference}{a.source === 'admin' ? ' · manuel' : ''}</span></div>
                <div className="text-sm text-neutral-300">{fmtDate(a.date)} · {fmtTime(a.startTime)}–{fmtTime(a.endTime)}</div>
                <div className="text-sm text-neutral-400">{a.service} · {fmtPrice(a.price)} · {a.phone}</div>
              </div>
              <div className="flex flex-wrap gap-1">
                {a.status !== 'cancelled' && <>
                  {a.status === 'confirmed' && <><button className="btn-ghost btn-sm" onClick={() => setSt(a, 'completed')}>Terminé</button><button className="btn-ghost btn-sm" onClick={() => setSt(a, 'no_show')}>Absent</button></>}
                  {a.status === 'confirmed' && <button className="btn-ghost btn-sm" aria-label="Message SMS au client" title="Message SMS au client" onClick={() => setSmsOf(a)}><MessageSquare size={15} /></button>}
                  <button className="btn-ghost btn-sm" aria-label="Modifier" onClick={() => setEdit(a)}><Pencil size={15} /></button>
                  <button className="btn-ghost btn-sm text-red-300" aria-label="Annuler" onClick={() => cancel(a)}><XCircle size={15} /></button>
                </>}
              </div>
            </div>
          ))}
        </div>
      )}

      {edit && <EditModal appt={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
      {smsOf && (
        <Modal title="Message au client" onClose={() => setSmsOf(null)}>
          <p className="mb-2 text-sm text-neutral-300">À envoyer à {smsOf.firstName} par SMS ({smsOf.phone}) :</p>
          <textarea readOnly className="input h-32 text-sm" value={smsText(smsOf)} onFocus={(e) => e.target.select()} />
          <button className="btn-gold mt-3 w-full" onClick={() => navigator.clipboard?.writeText(smsText(smsOf))}>Copier le message</button>
          <a className="btn-ghost mt-2 w-full" href={`sms:${smsOf.phone.replace(/\D/g, '')}?body=${encodeURIComponent(smsText(smsOf))}`}>Ouvrir dans Messages</a>
        </Modal>
      )}
    </div>
  )
}

function EditModal({ appt, onClose, onSaved }: { appt: Appt | null; onClose: () => void; onSaved: () => void }) {
  const [services, setServices] = useState<Service[]>([])
  const [date, setDate] = useState(appt?.date ?? todayMontreal())
  const [time, setTime] = useState(appt?.startTime ?? '')
  const [serviceId, setServiceId] = useState<number | ''>(appt?.serviceId ?? '')
  const [firstName, setFirstName] = useState('')
  const [phone, setPhone] = useState('')
  const [slots, setSlots] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { api<Service[]>('/admin/services').then((s) => { const act = s.filter((x) => x.isActive || x.id === appt?.serviceId); setServices(act); if (!serviceId && act[0]) setServiceId(act[0].id) }) }, [])
  // Créneaux libres pour la durée de la prestation choisie ; le RDV modifié ne bloque pas ses propres créneaux
  const duration = services.find((s) => s.id === serviceId)?.duration
  useEffect(() => {
    if (!duration) return
    api<{ slots: { time: string; available: boolean }[] }>(`/admin/slots?date=${date}&duration=${duration}${appt ? `&exclude=${appt.id}` : ''}`).then((r) => {
      const t = r.slots.filter((s) => s.available).map((s) => s.time)
      setSlots(t); setTime((c) => (t.includes(c) ? c : t[0] ?? ''))
    }).catch(() => setSlots([]))
  }, [date, duration, appt])

  const save = async () => {
    setBusy(true); setError('')
    try {
      if (appt) await api(`/admin/appointments/${appt.id}`, { method: 'PATCH', body: { date, startTime: time, serviceId } })
      else await api('/admin/appointments', { method: 'POST', body: { date, startTime: time, serviceId, firstName, phone } })
      onSaved()
    } catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }
  return (
    <Modal title={appt ? `Modifier ${appt.reference}` : 'Nouveau rendez-vous'} onClose={onClose}>
      <div className="space-y-3">
        {error && <p role="alert" className="rounded-lg bg-red-500/10 p-2 text-sm text-red-300">{error}</p>}
        {!appt && <><div><label className="label">Prénom</label><input className="input" value={firstName} onChange={(e) => setFirstName(e.target.value)} /></div>
          <div><label className="label">Téléphone</label><input className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></div></>}
        <div><label className="label">Date</label><input type="date" className="input" value={date} min={todayMontreal()} onChange={(e) => e.target.value && setDate(e.target.value)} /></div>
        <div><label className="label">Heure</label><select className="input" value={time} onChange={(e) => setTime(e.target.value)}>{slots.length === 0 && <option value="">Aucun créneau libre</option>}{slots.map((s) => <option key={s} value={s}>{fmtRange(s, duration)}</option>)}</select></div>
        <div><label className="label">Prestation</label><select className="input" value={serviceId} onChange={(e) => setServiceId(Number(e.target.value))}>{services.map((s) => <option key={s.id} value={s.id}>{s.name} — {fmtPrice(s.price)}{s.duration !== 60 ? ` (${fmtDuration(s.duration)})` : ''}</option>)}</select></div>
        <button className="btn-gold w-full" disabled={busy || !time || !serviceId} onClick={save}>Enregistrer</button>
      </div>
    </Modal>
  )
}
