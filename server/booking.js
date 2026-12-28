// Logique métier : disponibilités et réservations (toujours vérifiée côté serveur + contrainte DB)
import { all, get, run, tx, getSetting, nameKey } from './db.js'
import { notify, fmtDateFr } from './notify.js'
import { HttpError, isId, toMin, toTime, nowMontreal, weekdayOf, newToken, sha256, newReference, normalizeReference, normalizePhone, formatPhone, fmtDelay } from './util.js'

const SLOT_MIN = 60
export const CLIENT_IDLE_MS = 10 * 60 * 1000 // déconnexion de « Mes RDV » après 10 min d'inactivité (§7.4)

// ---- Chargement groupé : quelques requêtes par jour (ou par mois), puis calcul en mémoire ----
const businessHours = async () => new Map((await all('SELECT * FROM business_hours')).map((h) => [h.weekday, h]))
function hoursIn(hours, date) {
  const h = hours.get(weekdayOf(date))
  if (!h || !h.is_open) return null
  return { open: toMin(h.open_time), close: toMin(h.close_time) }
}

/** Horaires, plages bloquées et RDV actifs des dates [from, to]. excludeId = RDV en cours de modification. */
async function loadRange(from, to, excludeId = null) {
  const [hours, blocks, appts] = await Promise.all([
    businessHours(),
    all('SELECT * FROM blocked_slots WHERE block_date BETWEEN ? AND ?', from, to),
    all("SELECT id, appointment_date, start_min, end_min FROM appointments WHERE appointment_date BETWEEN ? AND ? AND status<>'cancelled' AND id<>?", from, to, excludeId ?? -1),
  ])
  const byDate = (rows, key) => { const m = new Map(); for (const r of rows) { if (!m.has(r[key])) m.set(r[key], []); m.get(r[key]).push(r) } return m }
  const b = byDate(blocks, 'block_date'), a = byDate(appts, 'appointment_date')
  return (date) => ({ date, hours: hoursIn(hours, date), blocks: b.get(date) ?? [], appts: a.get(date) ?? [] })
}
const loadDay = async (date, excludeId) => (await loadRange(date, date, excludeId))(date)

function overlaps(aS, aE, bS, bE) { return aS < bE && bS < aE }

/** Vérification en mémoire sur les données d'un jour (voir loadDay). */
function checkIn(day, startMin, endMin, now = nowMontreal()) {
  const { date, hours: h } = day
  if (date < now.date || (date === now.date && startMin <= now.minutes)) throw new HttpError(409, 'Ce créneau est déjà passé.')
  if (!h || startMin < h.open || endMin > h.close) throw new HttpError(409, 'Ce créneau est en dehors des horaires du salon.')
  for (const b of day.blocks) if (overlaps(startMin, endMin, b.start_min, b.end_min)) throw new HttpError(409, "Ce créneau n'est pas disponible.")
  for (const a of day.appts) if (overlaps(startMin, endMin, a.start_min, a.end_min)) throw new HttpError(409, 'Ce créneau vient d’être réservé. Veuillez en choisir un autre.')
}
const fitsIn = (day, s, e, now) => { try { checkIn(day, s, e, now); return true } catch { return false } }

/** Vérifie qu'une plage [start,end[ est réservable. excludeId = rendez-vous en cours de modification. */
export async function checkRange(date, startMin, endMin, excludeId = null) {
  checkIn(await loadDay(date, excludeId), startMin, endMin)
}

/** Durée la plus courte parmi les prestations actives : sert à savoir si un créneau peut accueillir au moins une prestation. */
export async function minDuration() {
  return (await get('SELECT MIN(duration_minutes) AS d FROM services WHERE is_active=1'))?.d ?? SLOT_MIN
}
/** Durée valide reçue d'un client HTTP, sinon la durée par défaut */
export const parseDuration = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 15 && n <= 480 ? n : undefined }

/** Créneaux calculés sur les données d'un jour déjà chargées. */
function slotsIn(day, duration, now = nowMontreal()) {
  const h = day.hours
  if (!h) return { open: false, duration, slots: [] }
  const slots = []
  for (let s = h.open; s + SLOT_MIN <= h.close; s += SLOT_MIN) slots.push({ time: toTime(s), available: fitsIn(day, s, s + duration, now) })
  const allBlocked = slots.length > 0 && slots.every((s) => !s.available) && day.blocks.some((b) => b.start_min <= h.open && b.end_min >= h.close)
  return { open: !allBlocked, duration, slots }
}

/**
 * Créneaux d'une journée : départs toutes les heures (grille du salon), disponibilité calculée pour la durée demandée.
 * Ex. pour une prestation de 90 min, 23 h 00 est indisponible (dépasserait minuit) et un RDV voisin peut bloquer le départ.
 * excludeId : RDV en cours de modification (son propre créneau ne doit pas le bloquer).
 */
export async function slotsFor(date, duration, excludeId = null) {
  const [d, day] = await Promise.all([duration ?? minDuration(), loadDay(date, excludeId)])
  return slotsIn(day, d)
}

/** Prestations actives avec, pour un départ donné, l'indication « tient dans ce créneau » (fits). */
export async function servicesAt(date, startTime, excludeId = null) {
  const [services, day] = await Promise.all([
    all('SELECT id, name, price, duration_minutes AS duration FROM services WHERE is_active=1 ORDER BY sort_order, id'),
    loadDay(date, excludeId),
  ])
  const now = nowMontreal()
  return services.map((s) => ({ ...s, fits: fitsIn(day, toMin(startTime), toMin(startTime) + s.duration, now) }))
}

/** Erreur de la base signalant un créneau déjà pris (index unique ou déclencheur anti-chevauchement) */
export const isSlotConflict = (e) => e?.code === '23505' || /SLOT_OVERLAP/.test(String(e?.message))

/** Jours d'un mois avec leur état (ouvert / fermé) — 4 requêtes pour tout le mois. */
export async function monthDays(month) {
  const [y, m] = month.split('-').map(Number)
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const now = nowMontreal()
  const [duration, dayOf] = await Promise.all([minDuration(), loadRange(`${month}-01`, `${month}-${String(n).padStart(2, '0')}`)])
  const days = []
  for (let d = 1; d <= n; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`
    const s = date < now.date ? { open: false, slots: [] } : slotsIn(dayOf(date), duration, now)
    days.push({ date, open: s.open && s.slots.some((x) => x.available) })
  }
  return days
}

export function log(appointmentId, reference, action, details = '') {
  return run('INSERT INTO appointments_logs (appointment_id, reference, action, details) VALUES (?,?,?,?)', appointmentId, reference, action, details)
}

const BLOCKED_MSG = 'La réservation en ligne n’est pas disponible pour ce numéro. Veuillez contacter le salon.'
/** Un numéro est bloqué dès qu'un client bloqué l'utilise (empêche de contourner le blocage en changeant de prénom). */
export const isPhoneBlocked = async (phone) => !!(await get('SELECT 1 FROM clients WHERE phone=? AND is_blocked=1', phone))

/** Client identifié par (prénom, téléphone) : plusieurs personnes peuvent partager un numéro (ex. parent et enfant). */
export async function upsertClient(firstName, phone) {
  const ex = await get('SELECT id, archived_at FROM clients WHERE phone=? AND name_key=?', phone, nameKey(firstName))
  if (ex) {
    // Un client archivé qui réserve de nouveau redevient actif (son historique est conservé).
    if (ex.archived_at) await run('UPDATE clients SET archived_at=NULL, updated_at=skb_now() WHERE id=?', ex.id)
    return ex.id
  }
  return (await run('INSERT INTO clients (first_name, name_key, phone) VALUES (?,?,?) RETURNING id', firstName, nameKey(firstName), phone)).rows[0].id
}

export function validateClientInput({ firstName, phone }) {
  const fn = String(firstName ?? '').trim().replace(/\s+/g, ' ')
  if (fn.length < 1 || fn.length > 50 || !nameKey(fn)) throw new HttpError(400, 'Veuillez entrer un prénom valide (50 caractères max).')
  const digits = normalizePhone(phone ?? '')
  if (digits.length < 10 || digits.length > 15) throw new HttpError(400, 'Veuillez entrer un numéro de téléphone valide (10 chiffres minimum).')
  return { firstName: fn, phone: digits }
}

export async function createAppointment({ serviceId, date, startTime, firstName, phone, source = 'online' }) {
  const c = validateClientInput({ firstName, phone })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !/^\d{2}:\d{2}$/.test(startTime ?? '')) throw new HttpError(400, 'Date ou heure invalide.')
  if (!isId(serviceId)) throw new HttpError(400, 'Prestation invalide.')
  return tx(async () => {
    if (source === 'online' && await isPhoneBlocked(c.phone)) throw new HttpError(403, BLOCKED_MSG)
    const svc = await get('SELECT * FROM services WHERE id=? AND is_active=1', serviceId)
    if (!svc) throw new HttpError(400, 'Prestation invalide.')
    const startMin = toMin(startTime)
    const endMin = startMin + svc.duration_minutes
    await checkRange(date, startMin, endMin)
    const clientId = await upsertClient(c.firstName, c.phone)
    const reference = newReference()
    let id
    try {
      id = (await run(`INSERT INTO appointments (reference, client_id, service_id, appointment_date, start_time, end_time, start_min, end_min, price_at_booking, source)
        VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id`, reference, clientId, svc.id, date, startTime, toTime(endMin), startMin, endMin, svc.price, source)).rows[0].id
    } catch (e) {
      if (isSlotConflict(e)) throw new HttpError(409, 'Ce créneau vient d’être réservé. Veuillez en choisir un autre.')
      throw e
    }
    await log(id, reference, 'created', `${source} ${date} ${startTime}`)
    if (source === 'online') await notify(`Nouveau RDV : ${fmtDateFr(date)} à ${startTime} (${svc.name}, ${svc.price} $)`, 'white_check_mark')
    return { id, clientId, ...(await publicView(id)) }
  })
}

const SELECT_APPT = `SELECT a.*, c.first_name, c.phone, s.name AS service_name FROM appointments a JOIN clients c ON c.id=a.client_id JOIN services s ON s.id=a.service_id`

export const publicView = async (id) => viewOf(await get(`${SELECT_APPT} WHERE a.id=?`, id))
function viewOf(a) {
  return a && {
    reference: a.reference, serviceId: a.service_id, firstName: a.first_name, phone: formatPhone(a.phone), service: a.service_name,
    price: a.price_at_booking, date: a.appointment_date, startTime: a.start_time, endTime: a.end_time, status: a.status,
  }
}

// ================= Espace client « Mes RDV » =================
/** Identification par prénom + téléphone (§7.4). Message d'échec volontairement générique. */
export async function clientLogin({ firstName, phone }) {
  const fail = () => new HttpError(401, 'Aucun rendez-vous ne correspond à ces informations. Vérifiez votre prénom et votre numéro de téléphone.')
  const key = nameKey(firstName), digits = normalizePhone(phone ?? '')
  if (!key || digits.length < 10) throw fail()
  const c = await get('SELECT * FROM clients WHERE phone=? AND name_key=? AND archived_at IS NULL', digits, key)
  if (!c) throw fail()
  if (!(await get('SELECT 1 FROM appointments WHERE client_id=? LIMIT 1', c.id))) throw fail()
  return { token: await openClientSession(c.id), firstName: c.first_name }
}

/** Ouvre une session « Mes RDV » (10 min d'inactivité) et renvoie le jeton en clair (seul son hash est stocké). */
export async function openClientSession(clientId) {
  const token = newToken()
  await run('INSERT INTO client_sessions (token_hash, client_id, last_seen) VALUES (?,?,?)', sha256(token), clientId, Date.now())
  return token
}

/** Session client valide (inactivité < 10 min) ; prolonge la session à chaque appel. */
export async function clientSession(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null
  const h = sha256(token)
  const s = await get('SELECT * FROM client_sessions WHERE token_hash=?', h)
  if (!s) return null
  if (Date.now() - s.last_seen > CLIENT_IDLE_MS) { await run('DELETE FROM client_sessions WHERE token_hash=?', h); return null }
  await run('UPDATE client_sessions SET last_seen=? WHERE token_hash=?', Date.now(), h)
  return { clientId: s.client_id, tokenHash: h }
}
export const clientLogout = (tokenHash) => run('DELETE FROM client_sessions WHERE token_hash=?', tokenHash)

/** RDV en cours du client : confirmés et pas encore terminés. */
export async function clientAppointments(clientId) {
  const now = nowMontreal()
  const rows = await all(`${SELECT_APPT} WHERE a.client_id=? AND a.status='confirmed' AND (a.appointment_date > ? OR (a.appointment_date = ? AND a.end_min > ?))
    ORDER BY a.appointment_date, a.start_min`, clientId, now.date, now.date, now.minutes)
  return rows.map(viewOf)
}
/** RDV désigné par sa référence, à condition qu'il appartienne au client connecté. */
export async function clientAppointmentId(clientId, reference) {
  const a = await get('SELECT id FROM appointments WHERE reference=? AND client_id=?', normalizeReference(reference), clientId)
  if (!a) throw new HttpError(404, 'Rendez-vous introuvable.')
  return a.id
}

async function assertClientWindow(a, verb) {
  const limit = Number((await getSetting('cancel_limit_minutes')) ?? 60)
  const now = nowMontreal()
  const nowAbs = Date.parse(now.date + 'T00:00:00Z') / 60000 + now.minutes
  const startAbs = Date.parse(a.appointment_date + 'T00:00:00Z') / 60000 + a.start_min
  if (startAbs - nowAbs < limit) throw new HttpError(403, `${verb} en ligne n'est plus possible moins de ${fmtDelay(limit)} avant le rendez-vous. Veuillez contacter le salon.`)
}

/** Modification par le client depuis « Mes RDV » : même délai que l'annulation, disponibilité revérifiée. */
export async function modifyAppointmentByClient(id, { date, startTime, serviceId }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !/^\d{2}:\d{2}$/.test(startTime ?? '')) throw new HttpError(400, 'Date ou heure invalide.')
  await tx(async () => {
    const a = await get('SELECT a.*, c.phone FROM appointments a JOIN clients c ON c.id=a.client_id WHERE a.id=?', id)
    if (!a) throw new HttpError(404, 'Rendez-vous introuvable.')
    if (a.status !== 'confirmed') throw new HttpError(409, "Ce rendez-vous ne peut plus être modifié.")
    if (await isPhoneBlocked(a.phone)) throw new HttpError(403, BLOCKED_MSG)
    await assertClientWindow(a, 'La modification')
    const svc = await get('SELECT * FROM services WHERE id=? AND (is_active=1 OR id=?)', isId(serviceId) ? Number(serviceId) : a.service_id, a.service_id)
    if (!svc) throw new HttpError(400, 'Prestation invalide.')
    const sm = toMin(startTime), em = sm + svc.duration_minutes
    if (date !== a.appointment_date || sm !== a.start_min || em !== a.end_min) await checkRange(date, sm, em, id)
    const price = svc.id !== a.service_id ? svc.price : a.price_at_booking
    try {
      await run('UPDATE appointments SET service_id=?, appointment_date=?, start_time=?, end_time=?, start_min=?, end_min=?, price_at_booking=?, updated_at=skb_now() WHERE id=?',
        svc.id, date, startTime, toTime(em), sm, em, price, id)
    } catch (e) {
      if (isSlotConflict(e)) throw new HttpError(409, 'Ce créneau vient d’être réservé.')
      throw e
    }
    await log(id, a.reference, 'modified', `client ${date} ${startTime} service ${svc.id}`)
    await notify(`RDV modifié : ${fmtDateFr(date)} à ${startTime} (${svc.name}, ${price} $)`, 'pencil2')
  })
}

/** Annule un RDV. byAdmin ignore la limite d'annulation. */
export function cancelAppointment(id, byAdmin) {
  return tx(async () => {
    const a = await get('SELECT * FROM appointments WHERE id=?', id)
    if (!a) throw new HttpError(404, 'Rendez-vous introuvable.')
    if (a.status === 'cancelled') throw new HttpError(409, 'Ce rendez-vous est déjà annulé.')
    if (!byAdmin) {
      if (a.status !== 'confirmed') throw new HttpError(409, "Ce rendez-vous ne peut plus être annulé.")
      await assertClientWindow(a, "L'annulation")
    }
    await run("UPDATE appointments SET status='cancelled', cancelled_at=skb_now(), updated_at=skb_now() WHERE id=?", id)
    await log(id, a.reference, 'cancelled', byAdmin ? 'admin' : 'client')
    if (!byAdmin) {
      const svcName = (await get('SELECT name FROM services WHERE id=?', a.service_id))?.name ?? ''
      await notify(`RDV annulé : ${fmtDateFr(a.appointment_date)} à ${a.start_time} (${svcName}, ${a.price_at_booking} $)`, 'x')
    }
  })
}

/** Ménage : sessions client inactives et sessions admin expirées. */
export async function purgeSessions() {
  await run('DELETE FROM client_sessions WHERE last_seen < ?', Date.now() - CLIENT_IDLE_MS)
  await run('DELETE FROM admin_sessions WHERE expires_at < ?', Date.now())
}
