export const fmtTime = (t: string) => {
  const [h, m] = t.split(':')
  return `${h === '24' ? '00' : h} h ${m}`
}
export const toMinutes = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
/** Plage d'une heure : « 08h00 - 09h00 » (24:00 affiché 00h00) */
export const fmtRange = (start: string, minutes = 60) => {
  const [h, m] = start.split(':').map(Number)
  const t = h * 60 + m + minutes
  const f = (x: number) => `${String(Math.floor(x / 60) % 24).padStart(2, '0')}h${String(x % 60).padStart(2, '0')}`
  return `${f(h * 60 + m)} - ${f(t)}`
}
/** Créneau entre deux heures : « 08h00 - 09h30 » */
export const fmtSlot = (start: string, end: string) => fmtRange(start, toMinutes(end) - toMinutes(start))
export const fmtPrice = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2)} CAD`
export const fmtDate = (d: string) => {
  const s = new Intl.DateTimeFormat('fr-CA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'))
  return s.charAt(0).toUpperCase() + s.slice(1)
}
export const DAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi']
export const STATUS: Record<string, { label: string; cls: string }> = {
  confirmed: { label: 'Confirmé', cls: 'bg-emerald-500/15 text-emerald-300' },
  cancelled: { label: 'Annulé', cls: 'bg-red-500/15 text-red-300' },
  completed: { label: 'Terminé', cls: 'bg-sky-500/15 text-sky-300' },
  no_show: { label: 'Absent', cls: 'bg-amber-500/15 text-amber-300' },
}
export const todayMontreal = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montreal' }).format(new Date())
export const pad = (n: number) => String(n).padStart(2, '0')
export const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
export const addDays = (d: string, n: number) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }

/** Format nord-americain standard : (514) 555-1234 (accepte tout format de saisie, indicatif +1 ignore) */
export const fmtPhone = (raw: string) => {
  let d = raw.replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : raw.trim()
}
/** Formatage progressif pendant la saisie : (5 → (514 → (514) 5 → (514) 555-1234 */
export const typePhone = (raw: string) => {
  let d = raw.replace(/\D/g, '')
  if (d.length > 10 && d.startsWith('1')) d = d.slice(1)
  d = d.slice(0, 10)
  if (!d) return ''
  if (d.length < 4) return `(${d}`
  if (d.length < 7) return `(${d.slice(0, 3)}) ${d.slice(3)}`
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
}

/** Délai en minutes → « 30 min », « 1 h », « 1 h 30 ». */
export const fmtDelay = (m: number): string => { m = Math.round(Number(m) || 0); const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`) : `${r} min` }
