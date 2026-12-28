import express from 'express'
import cookieParser from './cookies.js'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { db, tx, getSetting, setSetting, nameKey } from './db.js'
import { HttpError, rateLimit, sweepRateLimits, sha256, newToken, verifyPassword, hashPassword, isDate, toMin, toTime, nowMontreal, formatPhone, normalizePhone } from './util.js'
import { sendPush, isValidTopic } from './notify.js'
import {
  modifyAppointmentByClient, slotsFor, servicesAt, parseDuration, isSlotConflict, monthDays, createAppointment, publicView, cancelAppointment, checkRange, log, validateClientInput, purgeSessions,
  clientLogin, clientSession, clientLogout, clientAppointments, clientAppointmentId, openClientSession,
} from './booking.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const app = express()
app.disable('x-powered-by')
app.use(express.json({ limit: '50kb' }))
app.use(cookieParser)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store')
  next()
})
// Protection CSRF : les écritures exigent du JSON (non forgeable par un formulaire cross-site).
// DELETE n'est pas concerné : un formulaire ne peut pas l'envoyer, et le cookie admin est SameSite=Strict.
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && !req.is('application/json')) return res.status(415).json({ error: 'Type de contenu invalide.' })
  next()
})

const wrap = (fn) => (req, res, next) => { try { Promise.resolve(fn(req, res, next)).catch(next) } catch (e) { next(e) } }
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max)
/** Motif LIKE pour chercher un téléphone : seulement si la recherche ressemble à un numéro (sinon « SKB-…3 » trouverait tous les numéros contenant 3). */
const phoneLike = (q) => { const d = /[a-z]/i.test(q) ? '' : normalizePhone(q); return d.length >= 3 ? `%${d}%` : '\u0000' }

// ================= PUBLIC =================
app.get('/api/public/info', (_req, res) => res.json({
  address: getSetting('salon_address'), phone: getSetting('salon_phone'), cancelLimitMinutes: Number(getSetting('cancel_limit_minutes')),
}))
// Avec ?date=&time= : chaque prestation indique si elle tient dans ce créneau (fits) selon sa durée.
app.get('/api/public/services', (req, res) => {
  const { date, time } = req.query
  if (isDate(date) && /^\d{2}:\d{2}$/.test(time ?? '')) return res.json(servicesAt(date, time))
  res.json(db.prepare('SELECT id, name, price, duration_minutes AS duration FROM services WHERE is_active=1 ORDER BY sort_order, id').all())
})
app.get('/api/public/month', (req, res) => {
  if (!/^\d{4}-\d{2}$/.test(req.query.month ?? '')) throw new HttpError(400, 'Mois invalide.')
  res.json(monthDays(req.query.month))
})
app.get('/api/public/slots', (req, res) => {
  if (!isDate(req.query.date)) throw new HttpError(400, 'Date invalide.')
  res.json(slotsFor(req.query.date, parseDuration(req.query.duration)))
})
app.post('/api/public/appointments', rateLimit(10, 10 * 60 * 1000), wrap((req, res) => {
  const { serviceId, date, startTime, firstName, phone } = req.body ?? {}
  const { id, ...r } = createAppointment({ serviceId: Number(serviceId), date, startTime, firstName, phone })
  pushEvent({ type: 'booking' })
  // L'écran de confirmation vaut connexion à « Mes RDV » : le client peut annuler ou modifier sans s'identifier.
  const clientId = db.prepare('SELECT client_id FROM appointments WHERE id=?').get(id).client_id
  res.status(201).json({ ...r, sessionToken: openClientSession(clientId) })
}))
// ---- Espace client « Mes RDV » (§5.1, §7.4) ----
// Jeton de session transmis par l'en-tête Authorization et gardé en mémoire par la page : il disparaît
// au retour à l'accueil ou à la fermeture du navigateur. Expiration après 10 min d'inactivité.
app.post('/api/public/client/login', rateLimit(10, 10 * 60 * 1000), (req, res) => {
  const { firstName, phone } = req.body ?? {}
  res.json(clientLogin({ firstName: str(firstName, 50), phone: str(phone, 30) }))
})
function clientAuth(req, _res, next) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')
  const s = m && clientSession(m[1])
  if (!s) return next(new HttpError(401, 'Votre session a expiré. Veuillez vous identifier de nouveau.'))
  req.client = s
  next()
}
app.post('/api/public/client/logout', clientAuth, (req, res) => { clientLogout(req.client.tokenHash); res.json({ ok: true }) })
app.get('/api/public/client/appointments', clientAuth, (req, res) => res.json({
  appointments: clientAppointments(req.client.clientId), cancelLimitMinutes: Number(getSetting('cancel_limit_minutes')),
}))
// Créneaux pour déplacer un RDV : le RDV lui-même ne bloque pas son propre créneau ni les créneaux voisins.
app.get('/api/public/client/appointments/:ref/slots', clientAuth, (req, res) => {
  if (!isDate(req.query.date)) throw new HttpError(400, 'Date invalide.')
  const id = clientAppointmentId(req.client.clientId, req.params.ref)
  res.json(slotsFor(req.query.date, parseDuration(req.query.duration), id))
})
app.post('/api/public/client/appointments/:ref/modify', clientAuth, rateLimit(20, 10 * 60 * 1000), (req, res) => {
  const id = clientAppointmentId(req.client.clientId, req.params.ref)
  const { date, startTime, serviceId } = req.body ?? {}
  modifyAppointmentByClient(id, { date, startTime, serviceId })
  pushEvent({ type: 'modify' })
  res.json(publicView(id))
})
app.post('/api/public/client/appointments/:ref/cancel', clientAuth, rateLimit(20, 10 * 60 * 1000), (req, res) => {
  const id = clientAppointmentId(req.client.clientId, req.params.ref)
  cancelAppointment(id, false)
  pushEvent({ type: 'cancel' })
  res.json(publicView(id))
})

// ================= ADMIN AUTH =================
const SESSION_MS = 8 * 3600 * 1000
const cookieOpts = { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: SESSION_MS / 1000 }

app.post('/api/admin/login', rateLimit(8, 15 * 60 * 1000), (req, res) => {
  const { email, password } = req.body ?? {}
  const u = db.prepare('SELECT * FROM admin_users WHERE email=?').get(str(email).toLowerCase())
  if (!u || !verifyPassword(String(password ?? ''), u.password_hash)) throw new HttpError(401, 'Identifiants incorrects.')
  const token = newToken()
  db.prepare('INSERT INTO admin_sessions (token_hash, admin_id, expires_at) VALUES (?,?,?)').run(sha256(token), u.id, Date.now() + SESSION_MS)
  res.setCookie('skb_session', token, cookieOpts)
  res.json({ email: u.email })
})
function auth(req, _res, next) {
  const t = req.cookies.skb_session
  if (t) {
    const s = db.prepare('SELECT s.*, u.email FROM admin_sessions s JOIN admin_users u ON u.id=s.admin_id WHERE token_hash=?').get(sha256(t))
    if (s && s.expires_at > Date.now()) { req.admin = s; req.sessionHash = s.token_hash; return next() }
  }
  next(new HttpError(401, 'Authentification requise.'))
}
app.post('/api/admin/logout', (req, res) => {
  const t = req.cookies.skb_session
  if (t) db.prepare('DELETE FROM admin_sessions WHERE token_hash=?').run(sha256(t))
  res.clearCookie('skb_session')
  res.json({ ok: true })
})
app.get('/api/admin/me', auth, (req, res) => res.json({ email: req.admin.email }))
app.use('/api/admin', auth) // tout ce qui suit est protégé (RG06)

app.post('/api/admin/password', rateLimit(10, 15 * 60 * 1000), (req, res) => {
  const { current, next } = req.body ?? {}
  const u = db.prepare('SELECT * FROM admin_users WHERE id=?').get(req.admin.admin_id)
  if (!verifyPassword(String(current ?? ''), u.password_hash)) throw new HttpError(400, 'Mot de passe actuel incorrect.')
  if (String(next ?? '').length < 10) throw new HttpError(400, 'Le nouveau mot de passe doit contenir au moins 10 caractères.')
  db.prepare('UPDATE admin_users SET password_hash=? WHERE id=?').run(hashPassword(next), u.id)
  db.prepare('DELETE FROM admin_sessions WHERE admin_id=? AND token_hash<>?').run(u.id, req.sessionHash)
  res.json({ ok: true })
})

// ---- Événements temps réel (notifications push locales via SSE) ----
const clients = new Set()
function pushEvent(e) { for (const r of clients) r.write(`data: ${JSON.stringify(e)}\n\n`) }
app.get('/api/admin/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })
  res.write('retry: 3000\n\n')
  clients.add(res)
  const ka = setInterval(() => res.write(': ka\n\n'), 25000)
  req.on('close', () => { clearInterval(ka); clients.delete(res) })
})
app.get('/api/admin/notifications', (_req, res) => res.json({
  items: db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 30').all(),
  unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE is_read=0').get().c,
}))
app.post('/api/admin/notifications/read', (_req, res) => { db.exec('UPDATE notifications SET is_read=1'); res.json({ ok: true }) })

// ---- Rendez-vous ----
const SELECT_APPT = `SELECT a.id, a.reference, a.client_id AS clientId, a.service_id AS serviceId, a.appointment_date AS date, a.start_time AS startTime, a.end_time AS endTime,
  a.price_at_booking AS price, a.status, a.source, a.created_at AS createdAt, a.cancelled_at AS cancelledAt,
  c.first_name AS firstName, c.phone, c.is_blocked AS clientBlocked, (c.archived_at IS NOT NULL) AS clientArchived, s.name AS service
  FROM appointments a JOIN clients c ON c.id=a.client_id JOIN services s ON s.id=a.service_id`
const fmt = (a) => ({ ...a, phone: formatPhone(a.phone), clientBlocked: !!a.clientBlocked, clientArchived: !!a.clientArchived })

app.get('/api/admin/appointments', (req, res) => {
  const w = [], p = []
  const { from, to, status, q } = req.query
  if (from) { w.push('a.appointment_date >= ?'); p.push(str(from, 10)) }
  if (to) { w.push('a.appointment_date <= ?'); p.push(str(to, 10)) }
  if (status) { w.push('a.status = ?'); p.push(str(status, 20)) }
  if (q) { const like = `%${str(q, 50)}%`; w.push('(c.first_name LIKE ? OR c.phone LIKE ? OR a.reference LIKE ?)'); p.push(like, phoneLike(str(q, 50)), like) }
  const rows = db.prepare(`${SELECT_APPT} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY a.appointment_date, a.start_min LIMIT 2000`).all(...p)
  res.json(rows.map(fmt))
})
app.post('/api/admin/appointments', wrap((req, res) => {
  const { serviceId, date, startTime, firstName, phone } = req.body ?? {}
  const r = createAppointment({ serviceId: Number(serviceId), date, startTime, firstName, phone, source: 'admin' })
  res.status(201).json(r)
}))
app.patch('/api/admin/appointments/:id', (req, res) => {
  const id = Number(req.params.id)
  const { date, startTime, serviceId, status } = req.body ?? {}
  tx(() => {
    const a = db.prepare('SELECT * FROM appointments WHERE id=?').get(id)
    if (!a) throw new HttpError(404, 'Rendez-vous introuvable.')
    if (status && ['completed', 'no_show', 'confirmed'].includes(status) && !date && !startTime && !serviceId) {
      if (a.status === 'cancelled') throw new HttpError(409, 'Rendez-vous annulé.')
      db.prepare("UPDATE appointments SET status=?, updated_at=datetime('now') WHERE id=?").run(status, id)
      return log(id, a.reference, 'status', status)
    }
    if (a.status === 'cancelled') throw new HttpError(409, 'Un rendez-vous annulé ne peut pas être modifié.')
    const svc = db.prepare('SELECT * FROM services WHERE id=?').get(serviceId ? Number(serviceId) : a.service_id)
    if (!svc) throw new HttpError(400, 'Prestation invalide.')
    const nd = date ?? a.appointment_date, ns = startTime ?? a.start_time
    if (!isDate(nd) || !/^\d{2}:\d{2}$/.test(ns)) throw new HttpError(400, 'Date ou heure invalide.')
    const sm = toMin(ns), em = sm + svc.duration_minutes
    const timeChanged = nd !== a.appointment_date || sm !== a.start_min || em !== a.end_min
    if (timeChanged) checkRange(nd, sm, em, id)
    const price = svc.id !== a.service_id ? svc.price : a.price_at_booking
    try {
      db.prepare("UPDATE appointments SET service_id=?, appointment_date=?, start_time=?, end_time=?, start_min=?, end_min=?, price_at_booking=?, updated_at=datetime('now') WHERE id=?")
        .run(svc.id, nd, ns, toTime(em), sm, em, price, id)
    } catch (e) { if (isSlotConflict(e)) throw new HttpError(409, 'Ce créneau est déjà réservé.'); throw e }
    log(id, a.reference, 'modified', `${nd} ${ns} service ${svc.id}`)
  })
  res.json(fmt(db.prepare(`${SELECT_APPT} WHERE a.id=?`).get(id)))
})
app.post('/api/admin/appointments/:id/cancel', (req, res) => { cancelAppointment(Number(req.params.id), true); res.json({ ok: true }) })
// Créneaux pour l'ajout / la modification d'un RDV par l'admin, selon la durée de la prestation choisie
app.get('/api/admin/slots', (req, res) => {
  if (!isDate(req.query.date)) throw new HttpError(400, 'Date invalide.')
  res.json(slotsFor(req.query.date, parseDuration(req.query.duration), Number(req.query.exclude) || null))
})

// ---- Clients ----
// ?archived=1 : clients supprimés (archives) ; sinon clients actifs
app.get('/api/admin/clients', (req, res) => {
  const q = str(req.query.q, 50)
  const archived = req.query.archived === '1'
  const rows = db.prepare(`SELECT c.id, c.first_name AS firstName, c.phone, c.is_blocked AS isBlocked, c.archived_at AS archivedAt, c.created_at AS createdAt, (SELECT COUNT(*) FROM appointments WHERE client_id=c.id) AS appointments
    FROM clients c WHERE (c.archived_at IS NOT NULL) = ? AND (?='' OR c.first_name LIKE ? OR c.name_key LIKE ? OR c.phone LIKE ?) ORDER BY c.first_name COLLATE NOCASE LIMIT 1000`)
    .all(archived ? 1 : 0, q, `%${q}%`, `%${nameKey(q) || q}%`, phoneLike(q))
  res.json(rows.map((r) => ({ ...r, phone: formatPhone(r.phone), isBlocked: !!r.isBlocked })))
})
app.get('/api/admin/clients/:id', (req, res) => {
  const c = db.prepare('SELECT id, first_name AS firstName, phone, is_blocked AS isBlocked, archived_at AS archivedAt, created_at AS createdAt FROM clients WHERE id=?').get(Number(req.params.id))
  if (!c) throw new HttpError(404, 'Client introuvable.')
  res.json({ ...c, phone: formatPhone(c.phone), isBlocked: !!c.isBlocked, history: db.prepare(`${SELECT_APPT} WHERE a.client_id=? ORDER BY a.appointment_date DESC, a.start_min DESC`).all(c.id).map(fmt) })
})
app.patch('/api/admin/clients/:id', (req, res) => {
  const v = validateClientInput(req.body ?? {})
  try { db.prepare("UPDATE clients SET first_name=?, name_key=?, phone=?, updated_at=datetime('now') WHERE id=?").run(v.firstName, nameKey(v.firstName), v.phone, Number(req.params.id)) }
  catch (e) { if (String(e.message).includes('UNIQUE')) throw new HttpError(409, 'Un autre client porte déjà ce prénom avec ce numéro.'); throw e }
  res.json({ ok: true })
})
// Blocage (§7.4) : le client ne peut plus réserver ni modifier en ligne ; l'administrateur peut toujours lui ajouter un RDV.
app.post('/api/admin/clients/:id/block', (req, res) => {
  const id = Number(req.params.id), blocked = req.body?.blocked !== false
  const r = db.prepare("UPDATE clients SET is_blocked=?, updated_at=datetime('now') WHERE id=?").run(blocked ? 1 : 0, id)
  if (!r.changes) throw new HttpError(404, 'Client introuvable.')
  if (blocked) db.prepare('DELETE FROM client_sessions WHERE client_id=?').run(id)
  res.json({ ok: true })
})
app.delete('/api/admin/clients/:id', (req, res) => {
  const id = Number(req.params.id)
  tx(() => {
    const now = nowMontreal()
    const future = db.prepare("SELECT COUNT(*) c FROM appointments WHERE client_id=? AND status='confirmed' AND (appointment_date > ? OR (appointment_date = ? AND end_min > ?))").get(id, now.date, now.date, now.minutes).c
    if (future) throw new HttpError(409, 'Ce client a des rendez-vous à venir. Annulez-les avant de le supprimer.')
    // Suppression = archivage : le client disparaît de la liste, son historique de réservations reste consultable (RG14).
    const r = db.prepare("UPDATE clients SET archived_at=datetime('now'), updated_at=datetime('now') WHERE id=? AND archived_at IS NULL").run(id)
    if (!r.changes) throw new HttpError(404, 'Client introuvable ou déjà archivé.')
    db.prepare('DELETE FROM client_sessions WHERE client_id=?').run(id)
  })
  res.json({ ok: true })
})
app.post('/api/admin/clients/:id/restore', (req, res) => {
  const r = db.prepare("UPDATE clients SET archived_at=NULL, updated_at=datetime('now') WHERE id=? AND archived_at IS NOT NULL").run(Number(req.params.id))
  if (!r.changes) throw new HttpError(404, 'Client introuvable ou non archivé.')
  res.json({ ok: true })
})

// ---- Disponibilités ----
app.get('/api/admin/hours', (_req, res) => res.json(db.prepare('SELECT weekday, is_open AS isOpen, open_time AS openTime, close_time AS closeTime FROM business_hours ORDER BY weekday').all().map((h) => ({ ...h, isOpen: !!h.isOpen }))))
app.put('/api/admin/hours', (req, res) => {
  const list = req.body
  if (!Array.isArray(list) || list.length !== 7) throw new HttpError(400, 'Horaires invalides.')
  tx(() => {
    for (const h of list) {
      if (!/^\d{2}:\d{2}$/.test(h.openTime) || !/^\d{2}:\d{2}$/.test(h.closeTime) || toMin(h.closeTime) > 1440 || toMin(h.openTime) >= toMin(h.closeTime)) throw new HttpError(400, "Heures d'ouverture invalides.")
      db.prepare('UPDATE business_hours SET is_open=?, open_time=?, close_time=? WHERE weekday=?').run(h.isOpen ? 1 : 0, h.openTime, h.closeTime, Number(h.weekday))
    }
  }) // les réservations existantes ne sont jamais supprimées
  res.json({ ok: true })
})
app.get('/api/admin/blocks', (req, res) => res.json(db.prepare('SELECT id, block_date AS date, start_time AS startTime, end_time AS endTime, reason FROM blocked_slots WHERE block_date >= ? ORDER BY block_date, start_min').all(str(req.query.from, 10) || nowMontreal().date)))
app.post('/api/admin/blocks', (req, res) => {
  const { date, endDate, startTime, endTime, reason } = req.body ?? {}
  const st = startTime ?? '00:00', et = endTime ?? '24:00'
  if (!isDate(date) || (endDate && !isDate(endDate)) || !/^\d{2}:\d{2}$/.test(st) || !/^\d{2}:\d{2}$/.test(et) || toMin(st) >= toMin(et) || toMin(et) > 1440) throw new HttpError(400, 'Période invalide.')
  const end = endDate || date
  if (end < date) throw new HttpError(400, 'La date de fin précède la date de début.')
  let n = 0
  tx(() => {
    for (let d = new Date(date + 'T12:00:00Z'); d.toISOString().slice(0, 10) <= end && n < 366; d.setUTCDate(d.getUTCDate() + 1), n++) {
      db.prepare('INSERT INTO blocked_slots (block_date, start_time, end_time, start_min, end_min, reason) VALUES (?,?,?,?,?,?)').run(d.toISOString().slice(0, 10), st, et, toMin(st), toMin(et), str(reason, 100))
    }
  })
  res.status(201).json({ created: n })
})
app.delete('/api/admin/blocks/:id', (req, res) => { db.prepare('DELETE FROM blocked_slots WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }) })
app.get('/api/admin/day', (req, res) => { // vue d'un jour : créneaux libres / réservés / bloqués
  if (!isDate(req.query.date)) throw new HttpError(400, 'Date invalide.')
  const date = req.query.date
  const s = slotsFor(date)
  const appts = db.prepare(`${SELECT_APPT} WHERE a.appointment_date=? AND a.status<>'cancelled'`).all(date).map(fmt)
  const blocks = db.prepare('SELECT * FROM blocked_slots WHERE block_date=?').all(date)
  res.json(s.slots.map((sl) => {
    const m = toMin(sl.time)
    const appt = appts.find((a) => toMin(a.startTime) < m + 60 && m < toMin(a.endTime))
    const block = blocks.find((b) => b.start_min < m + 60 && m < b.end_min)
    return { time: sl.time, state: appt ? 'booked' : block ? 'blocked' : sl.available ? 'free' : 'past', appointment: appt ?? null, blockId: block?.id ?? null }
  }))
})

// ---- Prestations ----
app.get('/api/admin/services', (_req, res) => res.json(db.prepare('SELECT id, name, price, duration_minutes AS duration, is_active AS isActive FROM services ORDER BY sort_order, id').all().map((s) => ({ ...s, isActive: !!s.isActive }))))
function svcInput(b) {
  const name = str(b?.name, 60), price = Number(b?.price), duration = Number(b?.duration)
  if (!name || !(price >= 0) || !Number.isInteger(duration) || duration < 15 || duration > 480) throw new HttpError(400, 'Prestation invalide (nom, tarif ≥ 0, durée 15–480 min).')
  return { name, price, duration }
}
app.post('/api/admin/services', (req, res) => {
  const s = svcInput(req.body)
  const id = db.prepare('INSERT INTO services (name, price, duration_minutes, sort_order) VALUES (?,?,?,(SELECT COALESCE(MAX(sort_order),0)+1 FROM services))').run(s.name, s.price, s.duration).lastInsertRowid
  res.status(201).json({ id: Number(id) })
})
app.patch('/api/admin/services/:id', (req, res) => {
  const s = svcInput(req.body)
  db.prepare('UPDATE services SET name=?, price=?, duration_minutes=?, is_active=? WHERE id=?').run(s.name, s.price, s.duration, req.body.isActive === false ? 0 : 1, Number(req.params.id))
  res.json({ ok: true })
}) // pas de suppression physique : désactivation uniquement

// ---- Statistiques ----
app.get('/api/admin/dashboard', (_req, res) => {
  const now = nowMontreal()
  const upcoming = "status='confirmed' AND (appointment_date > @d OR (appointment_date = @d AND end_min > @m))"
  const one = (sql) => db.prepare(sql).get({ d: now.date, m: now.minutes })
  res.json({
    today: one("SELECT COUNT(*) c FROM appointments WHERE appointment_date=@d AND status<>'cancelled'").c,
    upcoming: one(`SELECT COUNT(*) c FROM appointments WHERE ${upcoming}`).c,
    cancelled: one("SELECT COUNT(*) c FROM appointments WHERE status='cancelled'").c,
    clients: one('SELECT COUNT(*) c FROM clients WHERE archived_at IS NULL').c,
    revenueBooked: one(`SELECT COALESCE(SUM(price_at_booking),0) s FROM appointments WHERE ${upcoming}`).s,
    revenueCollected: one("SELECT COALESCE(SUM(price_at_booking),0) s FROM appointments WHERE status='completed'").s,
    next: db.prepare(`${SELECT_APPT} WHERE a.status='confirmed' AND (a.appointment_date > @d OR (a.appointment_date = @d AND a.end_min > @m)) ORDER BY a.appointment_date, a.start_min LIMIT 8`).all({ d: now.date, m: now.minutes }).map(fmt),
  })
})
app.get('/api/admin/stats', (req, res) => {
  const from = str(req.query.from, 10) || '0000-01-01', to = str(req.query.to, 10) || '9999-12-31'
  const p = { f: from, t: to }
  const c = (st) => db.prepare(`SELECT COUNT(*) c FROM appointments WHERE appointment_date BETWEEN @f AND @t ${st}`).get(p).c
  res.json({
    total: c(''), confirmed: c("AND status='confirmed'"), completed: c("AND status='completed'"), cancelled: c("AND status='cancelled'"), noShow: c("AND status='no_show'"),
    topServices: db.prepare(`SELECT s.name, COUNT(*) count, SUM(a.price_at_booking) revenue FROM appointments a JOIN services s ON s.id=a.service_id WHERE a.status<>'cancelled' AND a.appointment_date BETWEEN @f AND @t GROUP BY s.id ORDER BY count DESC`).all(p),
    revenueByMonth: db.prepare(`SELECT substr(appointment_date,1,7) month, SUM(CASE WHEN status<>'cancelled' THEN price_at_booking ELSE 0 END) booked, SUM(CASE WHEN status='completed' THEN price_at_booking ELSE 0 END) collected
      FROM appointments WHERE appointment_date BETWEEN @f AND @t GROUP BY month ORDER BY month DESC`).all(p),
  })
})
app.get('/api/admin/logs', (_req, res) => res.json(db.prepare('SELECT * FROM appointments_logs ORDER BY id DESC LIMIT 200').all()))
app.get('/api/admin/export.csv', (req, res) => {
  const rows = db.prepare(`${SELECT_APPT} ORDER BY a.appointment_date, a.start_min`).all()
  const esc = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"` }
  const head = ['Référence', 'Date', 'Début', 'Fin', 'Client', 'Téléphone', 'Prestation', 'Prix (CAD)', 'Statut', 'Source', 'Créé le']
  const csv = [head.map(esc).join(';'), ...rows.map((a) => [a.reference, a.date, a.startTime, a.endTime, a.firstName, formatPhone(a.phone), a.service, a.price, a.status, a.source, a.createdAt].map(esc).join(';'))].join('\r\n')
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', 'attachment; filename="reservations-sk-barber.csv"')
  res.send('\uFEFF' + csv)
})

// ---- Paramètres ----
app.get('/api/admin/settings', (_req, res) => res.json({
  cancelLimitMinutes: Number(getSetting('cancel_limit_minutes')), address: getSetting('salon_address'), phone: getSetting('salon_phone'),
  ntfyTopic: getSetting('ntfy_topic') ?? '',
}))
app.put('/api/admin/settings', (req, res) => {
  const m = Number(req.body?.cancelLimitMinutes)
  if (!(Number.isInteger(m) && m >= 0 && m <= 43200)) throw new HttpError(400, 'Délai invalide.')
  setSetting('cancel_limit_minutes', m); setSetting('salon_address', str(req.body.address, 200)); setSetting('salon_phone', str(req.body.phone, 30))
  if (typeof req.body.ntfyTopic === 'string') {
    const t = req.body.ntfyTopic.trim()
    if (!isValidTopic(t)) throw new HttpError(400, 'Sujet ntfy invalide (lettres, chiffres, - et _ uniquement, 64 caractères max).')
    setSetting('ntfy_topic', t)
  }
  res.json({ ok: true })
})
app.post('/api/admin/settings/ntfy-test', async (req, res) => {
  const t = String(req.body?.ntfyTopic ?? getSetting('ntfy_topic') ?? '').trim()
  if (!t || !isValidTopic(t)) throw new HttpError(400, 'Renseignez un sujet ntfy valide.')
  if (!(await sendPush('Notification de test : votre téléphone recevra les nouveaux RDV, modifications et annulations.', { topic: t, tags: 'white_check_mark' })))
    throw new HttpError(502, "Envoi impossible vers ntfy. Vérifiez la connexion Internet de l'ordinateur.")
  res.json({ ok: true })
})

// ================= Frontend statique (build) =================
const dist = path.resolve(__dirname, '..', 'dist')
if (fs.existsSync(dist)) {
  app.use(express.static(dist))
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')))
}

app.use('/api', (_req, res) => res.status(404).json({ error: 'Introuvable.' }))
app.use((err, _req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  console.error(err)
  res.status(500).json({ error: 'Erreur interne du serveur.' })
})

purgeSessions()
setInterval(() => { purgeSessions(); sweepRateLimits() }, 60 * 1000)
const PORT = Number(process.env.PORT) || 3001
app.listen(PORT, () => console.log(`SK Barber API : http://localhost:${PORT}`))
