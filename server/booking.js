// Logique métier : disponibilités et réservations (toujours vérifiée côté serveur + contrainte DB)
import { db, tx, getSetting, nameKey } from './db.js'
import { notify, fmtDateFr } from './notify.js'
import { HttpError, toMin, toTime, nowMontreal, weekdayOf, newToken, sha256, newReference, normalizeReference, normalizePhone, formatPhone, fmtDelay } from './util.js'

const SLOT_MIN = 60
export const CLIENT_IDLE_MS = 10 * 60 * 1000 // déconnexion de « Mes RDV » après 10 min d'inactivité (§7.4)

export function hoursFor(date) {
  const h = db.prepare('SELECT * FROM business_hours WHERE weekday=?').get(weekdayOf(date))
  if (!h || !h.is_open) return null
  return { open: toMin(h.open_time), close: toMin(h.close_time) }
}

function overlaps(aS, aE, bS, bE) { return aS < bE && bS < aE }

/** Vérifie qu'une plage [start,end[ est réservable. excludeId = rendez-vous en cours de modification. */
export function checkRange(date, startMin, endMin, excludeId = null) {
  const now = nowMontreal()
  if (date < now.date || (date === now.date && startMin <= now.minutes)) throw new HttpError(409, 'Ce créneau est déjà passé.')
  const h = hoursFor(date)
  if (!h || startMin < h.open || endMin > h.close) throw new HttpError(409, 'Ce créneau est en dehors des horaires du salon.')
  for (const b of db.prepare('SELECT * FROM blocked_slots WHERE block_date=?').all(date)) {
    if (overlaps(startMin, endMin, b.start_min, b.end_min)) throw new HttpError(409, "Ce créneau n'est pas disponible.")
  }
  for (const a of db.prepare("SELECT * FROM appointments WHERE appointment_date=? AND status<>'cancelled' AND id<>?").all(date, excludeId ?? -1)) {
    if (overlaps(startMin, endMin, a.start_min, a.end_min)) throw new HttpError(409, 'Ce créneau vient d’être réservé. Veuillez en choisir un autre.')
  }
}

/** Durée la plus courte parmi les prestations actives : sert à savoir si un créneau peut accueillir au moins une prestation. */
export function minDuration() {
  return db.prepare('SELECT MIN(duration_minutes) d FROM services WHERE is_active=1').get().d ?? SLOT_MIN
}
/** Durée valide reçue d'un client HTTP, sinon la durée par défaut */
export const parseDuration = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 15 && n <= 480 ? n : undefined }

/**
 * Créneaux d'une journée : départs toutes les heures (grille du salon), disponibilité calculée pour la durée demandée.
 * Ex. pour une prestation de 90 min, 23 h 00 est indisponible (dépasserait minuit) et un RDV voisin peut bloquer le départ.
 * excludeId : RDV en cours de modification (son propre créneau ne doit pas le bloquer).
 */
export function slotsFor(date, duration = minDuration(), excludeId = null) {
  const h = hoursFor(date)
  if (!h) return { open: false, duration, slots: [] }
  const slots = []
  for (let s = h.open; s + SLOT_MIN <= h.close; s += SLOT_MIN) {
    let available = true
    try { checkRange(date, s, s + duration, excludeId) } catch { available = false }
    slots.push({ time: toTime(s), available })
  }
  const allBlocked = slots.length > 0 && slots.every((s) => !s.available) && db.prepare('SELECT COUNT(*) c FROM blocked_slots WHERE block_date=? AND start_min<=? AND end_min>=?').get(date, h.open, h.close).c > 0
  return { open: !allBlocked, duration, slots }
}

/** Prestations actives avec, pour un départ donné, l'indication « tient dans ce créneau » (fits). */
export function servicesAt(date, startTime, excludeId = null) {
  return db.prepare('SELECT id, name, price, duration_minutes AS duration FROM services WHERE is_active=1 ORDER BY sort_order, id').all().map((s) => {
    let fits = true
    try { checkRange(date, toMin(startTime), toMin(startTime) + s.duration, excludeId) } catch { fits = false }
    return { ...s, fits }
  })
}

/** Erreur de la base signalant un créneau déjà pris (index unique ou déclencheur anti-chevauchement) */
export const isSlotConflict = (e) => /UNIQUE|SLOT_OVERLAP/.test(String(e?.message))

/** Jours d'un mois avec leur état (ouvert / fermé) */
export function monthDays(month) {
  const [y, m] = month.split('-').map(Number)
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const today = nowMontreal().date
  const days = []
  for (let d = 1; d <= n; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`
    const s = date < today ? { open: false, slots: [] } : slotsFor(date)
    days.push({ date, open: s.open && s.slots.some((x) => x.available) })
  }
  return days
}

export function log(appointmentId, reference, action, details = '') {
  db.prepare('INSERT INTO appointments_logs (appointment_id, reference, action, details) VALUES (?,?,?,?)').run(appointmentId, reference, action, details)
}

const BLOCKED_MSG = 'La réservation en ligne n’est pas disponible pour ce numéro. Veuillez contacter le salon.'
/** Un numéro est bloqué dès qu'un client bloqué l'utilise (empêche de contourner le blocage en changeant de prénom). */
export const isPhoneBlocked = (phone) => !!db.prepare('SELECT 1 FROM clients WHERE phone=? AND is_blocked=1').get(phone)

/** Client identifié par (prénom, téléphone) : plusieurs personnes peuvent partager un numéro (ex. parent et enfant). */
export function upsertClient(firstName, phone) {
  const ex = db.prepare('SELECT id, archived_at FROM clients WHERE phone=? AND name_key=?').get(phone, nameKey(firstName))
  if (ex) {
    // Un client archivé qui réserve de nouveau redevient actif (son historique est conservé).
    if (ex.archived_at) db.prepare("UPDATE clients SET archived_at=NULL, updated_at=datetime('now') WHERE id=?").run(ex.id)
    return ex.id
  }
  return Number(db.prepare('INSERT INTO clients (first_name, name_key, phone) VALUES (?,?,?)').run(firstName, nameKey(firstName), phone).lastInsertRowid)
}

export function validateClientInput({ firstName, phone }) {
  const fn = String(firstName ?? '').trim().replace(/\s+/g, ' ')
  if (fn.length < 1 || fn.length > 50 || !nameKey(fn)) throw new HttpError(400, 'Veuillez entrer un prénom valide (50 caractères max).')
  const digits = normalizePhone(phone ?? '')
  if (digits.length < 10 || digits.length > 15) throw new HttpError(400, 'Veuillez entrer un numéro de téléphone valide (10 chiffres minimum).')
  return { firstName: fn, phone: digits }
}

export function createAppointment({ serviceId, date, startTime, firstName, phone, source = 'online' }) {
  const c = validateClientInput({ firstName, phone })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !/^\d{2}:\d{2}$/.test(startTime ?? '')) throw new HttpError(400, 'Date ou heure invalide.')
  return tx(() => {
    if (source === 'online' && isPhoneBlocked(c.phone)) throw new HttpError(403, BLOCKED_MSG)
    const svc = db.prepare('SELECT * FROM services WHERE id=? AND is_active=1').get(serviceId)
    if (!svc) throw new HttpError(400, 'Prestation invalide.')
    const startMin = toMin(startTime)
    const endMin = startMin + svc.duration_minutes
    checkRange(date, startMin, endMin)
    const clientId = upsertClient(c.firstName, c.phone)
    const reference = newReference()
    let id
    try {
      id = Number(db.prepare(`INSERT INTO appointments (reference, client_id, service_id, appointment_date, start_time, end_time, start_min, end_min, price_at_booking, source)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(reference, clientId, svc.id, date, startTime, toTime(endMin), startMin, endMin, svc.price, source).lastInsertRowid)
    } catch (e) {
      if (isSlotConflict(e)) throw new HttpError(409, 'Ce créneau vient d’être réservé. Veuillez en choisir un autre.')
      throw e
    }
    log(id, reference, 'created', `${source} ${date} ${startTime}`)
    if (source === 'online') notify(`Nouveau RDV : ${fmtDateFr(date)} à ${startTime} (${svc.name}, ${svc.price} $)`, 'white_check_mark')
    return { id, ...publicView(id) }
  })
}

const SELECT_APPT = `SELECT a.*, c.first_name, c.phone, s.name AS service_name FROM appointments a JOIN clients c ON c.id=a.client_id JOIN services s ON s.id=a.service_id`

export function publicView(id) {
  const a = db.prepare(`${SELECT_APPT} WHERE a.id=?`).get(id)
  return a && {
    reference: a.reference, serviceId: a.service_id, firstName: a.first_name, phone: formatPhone(a.phone), service: a.service_name,
    price: a.price_at_booking, date: a.appointment_date, startTime: a.start_time, endTime: a.end_time, status: a.status,
  }
}

// ================= Espace client « Mes RDV » =================
/** Identification par prénom + téléphone (§7.4). Message d'échec volontairement générique. */
export function clientLogin({ firstName, phone }) {
  const fail = () => new HttpError(401, 'Aucun rendez-vous ne correspond à ces informations. Vérifiez votre prénom et votre numéro de téléphone.')
  const key = nameKey(firstName), digits = normalizePhone(phone ?? '')
  if (!key || digits.length < 10) throw fail()
  const c = db.prepare('SELECT * FROM clients WHERE phone=? AND name_key=? AND archived_at IS NULL').get(digits, key)
  if (!c) throw fail()
  if (!db.prepare('SELECT 1 FROM appointments WHERE client_id=?').get(c.id)) throw fail()
  return { token: openClientSession(c.id), firstName: c.first_name }
}

/** Ouvre une session « Mes RDV » (10 min d'inactivité) et renvoie le jeton en clair (seul son hash est stocké). */
export function openClientSession(clientId) {
  const token = newToken()
  db.prepare('INSERT INTO client_sessions (token_hash, client_id, last_seen) VALUES (?,?,?)').run(sha256(token), clientId, Date.now())
  return token
}

/** Session client valide (inactivité < 10 min) ; prolonge la session à chaque appel. */
export function clientSession(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null
  const h = sha256(token)
  const s = db.prepare('SELECT * FROM client_sessions WHERE token_hash=?').get(h)
  if (!s) return null
  if (Date.now() - s.last_seen > CLIENT_IDLE_MS) { db.prepare('DELETE FROM client_sessions WHERE token_hash=?').run(h); return null }
  db.prepare('UPDATE client_sessions SET last_seen=? WHERE token_hash=?').run(Date.now(), h)
  return { clientId: s.client_id, tokenHash: h }
}
export const clientLogout = (tokenHash) => db.prepare('DELETE FROM client_sessions WHERE token_hash=?').run(tokenHash)

/** RDV en cours du client : confirmés et pas encore terminés. */
export function clientAppointments(clientId) {
  const now = nowMontreal()
  return db.prepare(`SELECT id FROM appointments WHERE client_id=? AND status='confirmed' AND (appointment_date > ? OR (appointment_date = ? AND end_min > ?))
    ORDER BY appointment_date, start_min`).all(clientId, now.date, now.date, now.minutes).map((r) => publicView(r.id))
}
/** RDV désigné par sa référence, à condition qu'il appartienne au client connecté. */
export function clientAppointmentId(clientId, reference) {
  const a = db.prepare('SELECT id FROM appointments WHERE reference=? AND client_id=?').get(normalizeReference(reference), clientId)
  if (!a) throw new HttpError(404, 'Rendez-vous introuvable.')
  return a.id
}

function assertClientWindow(a, verb) {
  const limit = Number(getSetting('cancel_limit_minutes') ?? 60)
  const now = nowMontreal()
  const nowAbs = Date.parse(now.date + 'T00:00:00Z') / 60000 + now.minutes
  const startAbs = Date.parse(a.appointment_date + 'T00:00:00Z') / 60000 + a.start_min
  if (startAbs - nowAbs < limit) throw new HttpError(403, `${verb} en ligne n'est plus possible moins de ${fmtDelay(limit)} avant le rendez-vous. Veuillez contacter le salon.`)
}

/** Modification par le client depuis « Mes RDV » : même délai que l'annulation, disponibilité revérifiée. */
export function modifyAppointmentByClient(id, { date, startTime, serviceId }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || !/^\d{2}:\d{2}$/.test(startTime ?? '')) throw new HttpError(400, 'Date ou heure invalide.')
  tx(() => {
    const a = db.prepare('SELECT a.*, c.phone FROM appointments a JOIN clients c ON c.id=a.client_id WHERE a.id=?').get(id)
    if (!a) throw new HttpError(404, 'Rendez-vous introuvable.')
    if (a.status !== 'confirmed') throw new HttpError(409, "Ce rendez-vous ne peut plus être modifié.")
    if (isPhoneBlocked(a.phone)) throw new HttpError(403, BLOCKED_MSG)
    assertClientWindow(a, 'La modification')
    const svc = db.prepare('SELECT * FROM services WHERE id=? AND (is_active=1 OR id=?)').get(Number(serviceId) || a.service_id, a.service_id)
    if (!svc) throw new HttpError(400, 'Prestation invalide.')
    const sm = toMin(startTime), em = sm + svc.duration_minutes
    if (date !== a.appointment_date || sm !== a.start_min || em !== a.end_min) checkRange(date, sm, em, id)
    const price = svc.id !== a.service_id ? svc.price : a.price_at_booking
    try {
      db.prepare("UPDATE appointments SET service_id=?, appointment_date=?, start_time=?, end_time=?, start_min=?, end_min=?, price_at_booking=?, updated_at=datetime('now') WHERE id=?")
        .run(svc.id, date, startTime, toTime(em), sm, em, price, id)
    } catch (e) {
      if (isSlotConflict(e)) throw new HttpError(409, 'Ce créneau vient d’être réservé.')
      throw e
    }
    log(id, a.reference, 'modified', `client ${date} ${startTime} service ${svc.id}`)
    notify(`RDV modifié : ${fmtDateFr(date)} à ${startTime} (${svc.name}, ${price} $)`, 'pencil2')
  })
}

/** Annule un RDV. byAdmin ignore la limite d'annulation. */
export function cancelAppointment(id, byAdmin) {
  return tx(() => {
    const a = db.prepare('SELECT * FROM appointments WHERE id=?').get(id)
    if (!a) throw new HttpError(404, 'Rendez-vous introuvable.')
    if (a.status === 'cancelled') throw new HttpError(409, 'Ce rendez-vous est déjà annulé.')
    if (!byAdmin) {
      if (a.status !== 'confirmed') throw new HttpError(409, "Ce rendez-vous ne peut plus être annulé.")
      assertClientWindow(a, "L'annulation")
    }
    db.prepare("UPDATE appointments SET status='cancelled', cancelled_at=datetime('now'), updated_at=datetime('now') WHERE id=?").run(id)
    log(id, a.reference, 'cancelled', byAdmin ? 'admin' : 'client')
    if (!byAdmin) {
      const svcName = db.prepare('SELECT name FROM services WHERE id=?').get(a.service_id)?.name ?? ''
      notify(`RDV annulé : ${fmtDateFr(a.appointment_date)} à ${a.start_time} (${svcName}, ${a.price_at_booking} $)`, 'x')
    }
  })
}

/** Ménage périodique : sessions client inactives et sessions admin expirées. */
export function purgeSessions() {
  db.prepare('DELETE FROM client_sessions WHERE last_seen < ?').run(Date.now() - CLIENT_IDLE_MS)
  db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(Date.now())
}
