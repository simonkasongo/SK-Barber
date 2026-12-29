import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarX, LogOut, Pencil, Scissors } from 'lucide-react'
import MonthCalendar from '../components/MonthCalendar'
import { api, fmtDuration, Service } from '../lib/api'
import { clientSession, useClientSession } from '../lib/clientSession'
import { fmtDate, fmtDelay, fmtPrice, fmtRange, fmtTime, typePhone } from '../lib/format'

interface B { reference: string; serviceId: number; firstName: string; service: string; price: number; date: string; startTime: string; endTime: string; status: string }
interface Slot { time: string; available: boolean }

/**
 * Espace client « Mes RDV » : identification par prénom + téléphone (§7.4).
 * La session (lib/clientSession) peut aussi venir de l'écran de confirmation d'une réservation.
 */
export default function MyAppointments() {
  const { token, firstName: who, notice, editRef } = useClientSession()
  const [list, setList] = useState<B[] | null>(null)
  const [limit, setLimit] = useState(60)
  const [error, setError] = useState('')
  const [openEdit] = useState(editRef) // RDV à ouvrir en modification (venant de la confirmation)
  useEffect(() => { if (editRef) clientSession.setEditRef(null) }, [editRef])

  // Formulaire d'identification
  const [firstName, setFirstName] = useState('')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => authed<{ appointments: B[]; cancelLimitMinutes: number }>('/public/client/appointments')
    .then((r) => { setList(r.appointments); setLimit(r.cancelLimitMinutes) })
    .catch((e) => setError(e.message)), [])
  useEffect(() => { if (token) load(); else setList(null) }, [token, load])
  const [flash, setFlash] = useState('')
  const setNotice = (m: string) => { clientSession.clearNotice(); setFlash(m) }
  const shown = flash || notice

  const login = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(''); setNotice('')
    if (!firstName.trim()) return setError('Veuillez entrer votre prénom.')
    if (phone.replace(/\D/g, '').length < 10) return setError('Veuillez entrer un numéro valide (10 chiffres).')
    setBusy(true)
    try {
      const r = await api<{ token: string; firstName: string }>('/public/client/login', { method: 'POST', body: { firstName: firstName.trim(), phone } })
      clientSession.start(r.token, r.firstName)
      setPhone('')
    } catch (err: any) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8">
      <h1 className="mb-4 text-center font-display text-2xl text-gold">Mes RDV</h1>
      {error && <div role="alert" className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-300">{error}</div>}
      {shown && <div className="mb-4 rounded-xl border border-gold/40 bg-gold/10 p-4 text-sm text-gold">{shown}</div>}

      {!token ? (
        <form onSubmit={login} className="card fade-up space-y-4">
          <p className="text-sm text-neutral-400">Identifiez-vous avec le prénom et le numéro de téléphone donnés lors de votre réservation.</p>
          <div><label className="label" htmlFor="fn">Prénom</label><input id="fn" className="input" autoComplete="given-name" maxLength={50} value={firstName} onChange={(e) => setFirstName(e.target.value)} /></div>
          <div><label className="label" htmlFor="ph">Numéro de téléphone</label><input id="ph" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="(514) 555-1234" value={phone} onChange={(e) => setPhone(typePhone(e.target.value))} /></div>
          <button className="btn-gold w-full" disabled={busy}>{busy ? 'Vérification…' : 'Accéder à mes RDV'}</button>
        </form>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-neutral-300">Bonjour <b>{who}</b></p>
            <button className="btn-ghost btn-sm" onClick={() => { setFlash(''); clientSession.end() }}><LogOut size={16} /> Quitter</button>
          </div>
          {!list ? <p className="text-neutral-400">Chargement…</p>
            : list.length === 0 ? <p className="card text-center text-neutral-400">Aucun rendez-vous à venir.</p>
            : list.map((b) => (
              <ApptCard key={b.reference} b={b} limit={limit} authed={authed} startEditing={b.reference === openEdit}
                onChanged={(msg) => { setError(''); setNotice(msg); load() }} onError={(m) => { setNotice(''); setError(m) }} />
            ))}
          <Link to="/reserver" className="btn-ghost w-full">Prendre un autre RDV</Link>
        </div>
      )}
      <Link to="/" className="btn-ghost mt-6">Accueil</Link>
    </main>
  )
}

type Authed = <T>(path: string, opts?: { method?: string; body?: unknown }) => Promise<T>
const authed: Authed = (path, opts) => clientSession.call(path, opts)

function ApptCard({ b, limit, authed, startEditing, onChanged, onError }: { b: B; limit: number; authed: Authed; startEditing?: boolean; onChanged: (msg: string) => void; onError: (m: string) => void }) {
  const [mode, setMode] = useState<'view' | 'confirm' | 'edit'>(startEditing ? 'edit' : 'view')
  const [busy, setBusy] = useState(false)
  const path = `/public/client/appointments/${encodeURIComponent(b.reference)}`

  const cancel = async () => {
    setBusy(true)
    try { await authed(path + '/cancel', { method: 'POST', body: {} }); onChanged(`Votre rendez-vous du ${fmtDate(b.date)} à ${fmtTime(b.startTime)} a été annulé.`) }
    catch (e: any) { onError(e.message); setMode('view') } finally { setBusy(false) }
  }

  if (mode === 'edit') return <EditForm b={b} authed={authed} path={path} onDone={(ok) => { setMode('view'); if (ok) onChanged('Votre rendez-vous a été modifié.') }} onError={onError} />

  return (
    <div className="card fade-up space-y-2">
      {([['Date', fmtDate(b.date)], ['Heure', `${fmtTime(b.startTime)} – ${fmtTime(b.endTime)}`], ['Prestation', b.service], ['Tarif', fmtPrice(b.price)], ['Référence', b.reference]] as const).map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4"><span className="text-neutral-400">{k}</span><span className="text-right font-medium">{v}</span></div>
      ))}
      {mode === 'view' ? (
        <div className="grid grid-cols-2 gap-2 pt-2">
          <button className="btn-gold btn-sm" onClick={() => setMode('edit')}><Pencil size={16} /> Modifier</button>
          <button className="btn-danger btn-sm" onClick={() => setMode('confirm')}><CalendarX size={16} /> Annuler</button>
        </div>
      ) : (
        <div className="mt-2 space-y-2 rounded-xl border border-red-500/40 bg-red-500/10 p-4">
          <p className="font-semibold">Confirmer l'annulation ?</p>
          <p className="text-sm text-neutral-300">Annulation possible jusqu'à {fmtDelay(limit)} avant le rendez-vous.</p>
          <div className="flex gap-2"><button className="btn-ghost flex-1" onClick={() => setMode('view')}>Non, garder</button><button className="btn-danger flex-1" disabled={busy} onClick={cancel}>Oui, annuler</button></div>
        </div>
      )}
    </div>
  )
}

function EditForm({ b, authed, path, onDone, onError }: { b: B; authed: Authed; path: string; onDone: (ok: boolean) => void; onError: (m: string) => void }) {
  const [services, setServices] = useState<Service[]>([])
  const [date, setDate] = useState<string | null>(b.date)
  const [slots, setSlots] = useState<Slot[] | null>(null)
  const [time, setTime] = useState<string | null>(b.startTime)
  const [serviceId, setServiceId] = useState<number>(b.serviceId)
  const [busy, setBusy] = useState(false)

  useEffect(() => { api<Service[]>('/public/services').then(setServices).catch(() => {}) }, [])
  // Durée de la prestation choisie (celle du RDV actuel si sa prestation n'est plus proposée)
  const toM = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
  const duration = services.find((s) => s.id === serviceId)?.duration ?? toM(b.endTime) - toM(b.startTime)
  // Créneaux de la date choisie pour cette durée ; le RDV modifié ne bloque pas ses propres créneaux (calcul serveur)
  useEffect(() => {
    if (!date) return
    let alive = true
    setSlots(null)
    authed<{ slots: Slot[] }>(`${path}/slots?date=${date}&duration=${duration}`).then((r) => {
      if (!alive) return
      setSlots(r.slots)
      setTime((t) => (t && r.slots.find((s) => s.time === t)?.available ? t : null))
    }).catch((e) => alive && onError(e.message))
    return () => { alive = false }
  }, [date, duration, path]) // authed / onError volontairement absents : nouvelles fonctions à chaque rendu

  const save = async () => {
    if (!date || !time) return
    setBusy(true)
    try { await authed(path + '/modify', { method: 'POST', body: { date, startTime: time, serviceId } }); onDone(true) }
    catch (e: any) { onError(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="fade-up space-y-4">
      <p className="text-center text-sm text-neutral-400">Choisissez la nouvelle date, l'heure et la prestation ({b.reference}).</p>
      <MonthCalendar value={date} onSelect={(d) => { setDate(d); setTime(null) }} />
      {date && (
        <div className="card">
          <h3 className="mb-3 font-semibold">{fmtDate(date)}</h3>
          {!slots ? <p className="text-neutral-400">Chargement…</p> : slots.length === 0 ? <p className="text-neutral-400">Aucun créneau ce jour.</p> : (
            <div className="grid grid-cols-2 gap-2">
              {slots.map((s) => (
                <button key={s.time} disabled={!s.available} onClick={() => setTime(s.time)}
                  className={`rounded-xl py-3 text-sm transition ${time === s.time ? 'bg-gold font-bold text-ink' : s.available ? 'bg-white/5 hover:bg-gold/20' : 'text-neutral-700 line-through'}`}>
                  {fmtRange(s.time)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="space-y-2">
        {services.map((s) => (
          <button key={s.id} onClick={() => setServiceId(s.id)} aria-pressed={serviceId === s.id}
            className={`flex w-full items-center justify-between rounded-2xl border p-4 text-left transition-all duration-300 ease-out hover:scale-[1.02] hover:border-gold ${serviceId === s.id ? 'scale-[1.03] border-gold bg-gold text-ink' : 'border-line bg-panel'}`}>
            <span className="flex items-center gap-3"><Scissors size={18} className={serviceId === s.id ? 'text-ink' : 'text-gold'} /><span><span className="font-semibold">{s.name}</span>{s.duration !== 60 && <span className="block text-xs opacity-75">{fmtDuration(s.duration)}</span>}</span></span>
            <span className={`font-bold ${serviceId === s.id ? 'text-ink' : 'text-gold'}`}>{fmtPrice(s.price)}</span>
          </button>
        ))}
      </div>
      <button className="btn-gold w-full" disabled={busy || !date || !time} onClick={save}>Enregistrer la modification</button>
      <button className="btn-ghost w-full" onClick={() => onDone(false)}>Annuler la modification</button>
    </div>
  )
}


