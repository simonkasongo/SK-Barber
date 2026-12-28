import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CalendarDays, CalendarX, Check, ChevronDown, MapPin, Pencil, Phone, Scissors } from 'lucide-react'
import Modal from '../components/Modal'
import { clientSession } from '../lib/clientSession'
import MonthCalendar from '../components/MonthCalendar'
import { api, fmtDuration, SalonInfo as Info, Service } from '../lib/api'
import { fmtDate, fmtDelay, fmtPhone, fmtPrice, fmtRange, fmtTime } from '../lib/format'

interface Slot { time: string; available: boolean }
interface Result { sessionToken: string; reference: string; firstName: string; phone: string; service: string; price: number; date: string; startTime: string; endTime: string }

const steps = ['Date', 'Prestation', 'Infos', 'Récap']
const endOf = (start: string, dur: number) => { const [h, m] = start.split(':').map(Number); const t = h * 60 + m + dur; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` }

export default function Booking() {
  const nav = useNavigate()
  const [step, setStep] = useState(0)
  const [reachedRecap, setReachedRecap] = useState(false)
  const goTo = (n: number) => {
    setStep(n)
    if (n === 3) setReachedRecap(true)
  }
  const [date, setDate] = useState<string | null>(null)
  // Calendrier replié une fois la date choisie : les créneaux s'affichent sans défiler
  const [calOpen, setCalOpen] = useState(true)
  const dateBar = useRef<HTMLDivElement>(null)
  const [slots, setSlots] = useState<Slot[] | null>(null)
  const [time, setTime] = useState<string | null>(null)
  const [services, setServices] = useState<Service[]>([])
  const [service, setService] = useState<Service | null>(null)
  const [firstName, setFirstName] = useState('')
  const [phone, setPhone] = useState('')
  const [errors, setErrors] = useState<{ firstName?: string; phone?: string }>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [info, setInfo] = useState<Info | null>(null)

  // Nouvelle réservation : toute session « Mes RDV » précédente est fermée
  useEffect(() => { clientSession.end() }, [])

  useEffect(() => {
    api<Service[]>('/public/services').then(setServices).catch((e) => setError(e.message))
    api<Info>('/public/info').then(setInfo).catch(() => {})
  }, [])

  // Disponibilités rafraîchies à la sélection de la date puis toutes les 20 s
  useEffect(() => {
    if (!date) return
    let alive = true
    const load = () => api<{ slots: Slot[] }>(`/public/slots?date=${date}`).then((r) => {
      if (!alive) return
      setSlots(r.slots)
      setTime((t) => (t && r.slots.find((s) => s.time === t)?.available ? t : null))
    }).catch((e) => alive && setError(e.message))
    setSlots(null); load()
    const i = setInterval(load, 20000)
    return () => { alive = false; clearInterval(i) }
  }, [date])

  // Prestations qui tiennent dans le créneau choisi (une prestation plus longue qu'une heure peut déborder sur un RDV suivant ou sur minuit)
  useEffect(() => {
    if (!date || !time) return
    let alive = true
    api<Service[]>(`/public/services?date=${date}&time=${time}`).then((list) => {
      if (!alive) return
      setServices(list)
      setService((cur) => (cur && list.find((s) => s.id === cur.id)?.fits !== false ? list.find((s) => s.id === cur.id) ?? null : null))
    }).catch(() => {})
    return () => { alive = false }
  }, [date, time])

  const validate = () => {
    const e: typeof errors = {}
    if (!firstName.trim()) e.firstName = 'Veuillez entrer votre prénom.'
    if (phone.replace(/\D/g, '').length < 10) e.phone = 'Veuillez entrer un numéro valide (10 chiffres).'
    setErrors(e)
    return !Object.keys(e).length
  }

  const confirm = async () => {
    if (!date || !time || !service) return
    setBusy(true); setError('')
    try {
      const r = await api<Result>('/public/appointments', { method: 'POST', body: { serviceId: service.id, date, startTime: time, firstName: firstName.trim(), phone } })
      clientSession.start(r.sessionToken, r.firstName) // l'écran de confirmation vaut connexion à « Mes RDV »
      setResult(r)
    } catch (e: any) {
      setError(e.message)
      if (e.status === 409) { setStep(0); setTime(null); if (date) api<{ slots: Slot[] }>(`/public/slots?date=${date}`).then((r) => setSlots(r.slots)).catch(() => {}) }
    } finally { setBusy(false) }
  }

  if (result) return <Confirmation r={result} info={info} />

  const canGoNext =
    (step === 0 && !!date && !!time) ||
    (step === 1 && !!service && service.fits !== false) ||
    (step === 2 && !!firstName.trim() && phone.replace(/\D/g, '').length >= 10)

  const handleNext = () => {
    if (step === 0 && date && time) goTo(1)
    else if (step === 1 && service) goTo(2)
    else if (step === 2 && validate()) goTo(3)
  }

  return (
    <main className="mx-auto w-full flex-1 max-w-xl px-4 pb-8 pt-6">
      <header className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button className="btn-ghost btn-sm" onClick={() => (step === 0 ? nav('/') : setStep(step - 1))} aria-label="Retour"><ArrowLeft size={18} /></button>
          <h1 className="font-display text-2xl text-gold">Prendre rendez-vous</h1>
        </div>
        {reachedRecap && step < 3 && (
          <button className="btn-ghost btn-sm" disabled={!canGoNext} onClick={handleNext} aria-label="Suivant"><ArrowRight size={18} /></button>
        )}
      </header>
      <ol className="mb-6 flex gap-1">
        {steps.map((s, i) => (
          <li key={s} className="flex-1">
            <div className={`h-1 rounded ${i <= step ? 'bg-gold' : 'bg-line'}`} />
            <span className={`mt-1 block text-center text-[14.67px] font-bold ${i === step ? 'text-gold' : 'text-neutral-500'}`}>{s}</span>
          </li>
        ))}
      </ol>
      {error && <div role="alert" className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">{error}</div>}

      {step === 0 && (
        <section className="fade-up space-y-4">
          <div ref={dateBar} className="scroll-mt-4">
            {date && (
              <button type="button" onClick={() => setCalOpen(!calOpen)} aria-expanded={calOpen}
                className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition ${calOpen ? 'mb-3 border-line bg-panel' : 'border-gold/50 bg-gold/10 hover:bg-gold/15'}`}>
                <span className="flex items-center gap-3"><CalendarDays size={20} className="shrink-0 text-gold" /><span className="font-semibold">{fmtDate(date)}</span></span>
                <span className="flex shrink-0 items-center gap-1 text-sm text-gold">{calOpen ? 'Replier' : 'Changer'}<ChevronDown size={18} className={`transition-transform duration-300 ${calOpen ? 'rotate-180' : ''}`} /></span>
              </button>
            )}
            {/* Repli animé (grid-rows 1fr → 0fr) : le calendrier reste monté et garde le mois affiché */}
            <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${calOpen || !date ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`} aria-hidden={!(calOpen || !date)} inert={!(calOpen || !date) || undefined}>
              <div className="min-h-0 overflow-hidden">
                <MonthCalendar value={date} onSelect={(d) => {
                  setDate(d); setTime(null); setError(''); setCalOpen(false)
                  // Ramène la barre de la date en haut de l'écran : les créneaux sont visibles juste en dessous
                  requestAnimationFrame(() => dateBar.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
                }} />
              </div>
            </div>
          </div>
          {date && (
            <div className="card">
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
          <button className="btn-gold w-full" disabled={!date || !time} onClick={() => goTo(1)}>Continuer</button>
        </section>
      )}

      {step === 1 && (
        <section className="fade-up space-y-3">
          {services.map((s) => (
            <button key={s.id} onClick={() => setService(s)} disabled={s.fits === false} aria-pressed={service?.id === s.id} className={`flex w-full items-center justify-between rounded-2xl border p-5 text-left transition-all duration-300 ease-out disabled:cursor-not-allowed disabled:opacity-40 enabled:hover:scale-[1.03] enabled:hover:border-gold enabled:hover:bg-gold/10 active:scale-100 ${service?.id === s.id ? 'scale-105 border-gold bg-gold text-ink shadow-[0_0_30px_rgba(212,175,55,.35)] hover:!bg-gold' : 'border-line bg-panel'}`}>
              <span className="flex items-center gap-3"><Scissors className={service?.id === s.id ? 'text-ink' : 'text-gold'} size={20} />
                <span><span className="font-semibold">{s.name}</span>
                  {(s.duration !== 60 || s.fits === false) && <span className="block text-xs opacity-75">{s.duration !== 60 && fmtDuration(s.duration)}{s.duration !== 60 && s.fits === false && ' · '}{s.fits === false && `Trop longue pour ${fmtTime(time!)}`}</span>}
                </span>
              </span>
              <span className={`text-lg font-bold ${service?.id === s.id ? 'text-ink' : 'text-gold'}`}>{fmtPrice(s.price)}</span>
            </button>
          ))}
          <button className="btn-gold w-full" disabled={!service} onClick={() => goTo(2)}>Continuer</button>
        </section>
      )}

      {step === 2 && (
        <section className="fade-up space-y-4">
          <div>
            <label className="label" htmlFor="fn">Prénom</label>
            <input id="fn" className="input" autoComplete="given-name" maxLength={50} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            {errors.firstName && <p className="mt-1 text-sm text-red-400">{errors.firstName}</p>}
          </div>
          <div>
            <label className="label" htmlFor="ph">Numéro de téléphone</label>
            <input id="ph" className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="514-555-1234" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
            {errors.phone && <p className="mt-1 text-sm text-red-400">{errors.phone}</p>}
          </div>
          <button className="btn-gold w-full" onClick={() => validate() && goTo(3)}>Continuer</button>
        </section>
      )}

      {step === 3 && date && time && service && (
        <section className="fade-up space-y-4">
          <div className="card space-y-2">
            {([['Prénom', firstName.trim()], ['Téléphone', fmtPhone(phone)], ['Prestation', service.name], ['Tarif', fmtPrice(service.price)], ['Date', fmtDate(date)], ['Début', fmtTime(time)], ['Fin', fmtTime(endOf(time, service.duration))]] as const).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 border-b border-line/60 pb-2 last:border-0"><span className="text-neutral-400">{k}</span><span className="text-right font-medium">{v}</span></div>
            ))}
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-400">
            <li>RDV sans engagement</li>
            <li>Annulation possible sur le site jusqu'à {fmtDelay(info?.cancelLimitMinutes ?? 60)} avant l'heure du RDV</li>
          </ul>
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" onClick={() => setStep(0)}>Modifier la date</button>
            <button className="btn-ghost flex-1" onClick={() => nav('/')}>Annuler</button>
          </div>
          <button className="btn-gold w-full" disabled={busy} onClick={confirm}>{busy ? 'Confirmation…' : 'Confirmer mon rendez-vous'}</button>
        </section>
      )}
    </main>
  )
}

function Confirmation({ r }: { r: Result; info: Info | null }) {
  const nav = useNavigate()
  const [ask, setAsk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [cancelled, setCancelled] = useState(false)
  const path = `/public/client/appointments/${encodeURIComponent(r.reference)}`

  const cancel = async () => {
    setBusy(true); setError('')
    try { await clientSession.call(path + '/cancel', { method: 'POST', body: {} }); setCancelled(true); setAsk(false) }
    catch (e: any) { if (e.status === 401) return nav('/mes-rdv'); setError(e.message) }
    finally { setBusy(false) }
  }
  const modify = () => { clientSession.setEditRef(r.reference); nav('/mes-rdv') }

  return (
    <main className="mx-auto flex w-full flex-1 max-w-md flex-col justify-center px-4 py-8">
      <div className={`pop-in overflow-hidden rounded-3xl border bg-panel ${cancelled ? 'border-red-500/50' : 'border-gold/50 shadow-[0_0_60px_rgba(212,175,55,.25)]'}`}>
        <div className={`px-6 py-6 text-center ${cancelled ? 'bg-red-600/90 text-white' : 'bg-gold text-ink'}`}>
          <div className="bounce-soft mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-white/90 text-ink">{cancelled ? <CalendarX size={30} strokeWidth={2.5} /> : <Check size={34} strokeWidth={3} />}</div>
          <h1 className="text-2xl font-extrabold">{cancelled ? 'Rendez-vous annulé' : 'Rendez-vous confirmé !'}</h1>
        </div>
        <div className="space-y-2 p-6">
          {([['Date', fmtDate(r.date)], ['Heure', `${fmtTime(r.startTime)} – ${fmtTime(r.endTime)}`], ['Prestation', r.service], ['Tarif', fmtPrice(r.price)]] as const).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4"><span className="text-neutral-400">{k}</span><span className={`text-right font-semibold ${cancelled ? 'line-through opacity-60' : ''}`}>{v}</span></div>
          ))}
          <div className="!mt-5 rounded-xl bg-black/30 p-3 text-center text-sm">
            <p className="text-neutral-400">Référence du rendez-vous</p>
            <p className="my-1 font-mono text-2xl font-bold tracking-wider text-gold">{r.reference}</p>
            {cancelled
              ? <p className="text-neutral-400">Votre rendez-vous a bien été annulé.</p>
              : <p className="text-neutral-400">Annulation et modification possible à tout moment via <i className="text-gold">Mes RDV</i>, sur la page d'accueil</p>}
          </div>
        </div>
      </div>
      {cancelled
        ? <button className="btn-gold mt-6" onClick={() => window.location.assign('/reserver')}>Prendre un autre RDV</button>
        : <button className="btn-ghost mt-6" onClick={() => { setError(''); setAsk(true) }}><CalendarX size={18} /> Annuler</button>}
      <Link to="/" className="btn-ghost mt-3">Retour à l'accueil</Link>

      {ask && (
        <Modal title="Annuler ce rendez-vous ?" onClose={() => setAsk(false)}>
          <p className="mb-4 text-sm text-neutral-300">{fmtDate(r.date)} à {fmtTime(r.startTime)} — {r.service}</p>
          {error && <p role="alert" className="mb-3 rounded-lg bg-red-500/10 p-2 text-sm text-red-300">{error}</p>}
          <div className="space-y-2">
            <button className="btn-danger w-full" disabled={busy} onClick={cancel}><CalendarX size={18} /> {busy ? 'Annulation…' : 'Oui, annuler'}</button>
            <button className="btn-gold w-full" disabled={busy} onClick={modify}><Pencil size={18} /> Modifier (date, heure ou prestation)</button>
            <button className="btn-ghost w-full" disabled={busy} onClick={() => setAsk(false)}>Non, garder mon rendez-vous</button>
          </div>
        </Modal>
      )}
    </main>
  )
}
