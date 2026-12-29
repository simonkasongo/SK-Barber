// Application Express (API). Utilisée par server/index.js en local et par api/index.js sur Vercel.
import express from 'express'
import cookieParser from './cookies.js'
import { all, get, run, tx, init, getSetting, setSetting, nameKey, DbUnavailable } from './db.js'
import { HttpError, isId, rateLimit, sweepRateLimits, sha256, newToken, verifyPassword, hashPassword, isDate, toMin, toTime, nowMontreal, formatPhone, normalizePhone } from './util.js'
import { sendPush, isValidTopic } from './notify.js'
import { storageMode, decodeImage, saveFile, removeFile, localDir, isLocalName } from './photos.js'
import {
  modifyAppointmentByClient, slotsFor, servicesAt, parseDuration, isSlotConflict, monthDays, createAppointment, publicView, cancelAppointment, checkRange, log, validateClientInput, purgeSessions,
  clientLogin, clientSession, clientLogout, clientAppointments, clientAppointmentId, openClientSession,
} from './booking.js'

const app = express()
export default app
app.disable('x-powered-by')
// Sur Vercel, l'adresse IP réelle du visiteur est fournie par le proxy (x-forwarded-for, réécrit par Vercel).
if (process.env.VERCEL) app.set('trust proxy', true)
const jsonSmall = express.json({ limit: '50kb' })
const PHOTO_UPLOAD = '/api/admin/photos'
// L'envoi d'une photo a son propre analyseur, plus large, placé APRÈS la vérification de la session admin
app.use((req, res, next) => (req.method === 'POST' && req.path === PHOTO_UPLOAD ? next() : jsonSmall(req, res, next)))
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
// Connexion + schéma au premier appel ; ménage des sessions au plus une fois par minute (pas de minuterie en serverless).
let lastPurge = 0
app.use('/api', async (_req, _res, next) => {
  await init()
  if (Date.now() - lastPurge > 60_000) { lastPurge = Date.now(); await purgeSessions(); sweepRateLimits() }
  next()
})

// État du service (diagnostic de la mise en ligne)
app.get('/api/health', (_req, res) => res.json({ ok: true }))

// Photos du bandeau de l'accueil (liste vide → le site affiche les photos d'origine intégrées au site)
const PHOTO_COLS = 'id, thumb_url AS thumb, large_url AS large'
app.get('/api/public/photos', async (_req, res) => res.json(await all(`SELECT ${PHOTO_COLS} FROM photos ORDER BY sort_order, id`)))
// Fichiers des photos en développement local (en ligne, ils sont servis par Vercel Blob)
app.get('/api/public/photo-file/:name', (req, res) => {
  if (storageMode() !== 'local' || !isLocalName(req.params.name)) return res.status(404).json({ error: 'Introuvable.' })
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  res.sendFile(req.params.name, { root: localDir() }, (err) => { if (err && !res.headersSent) res.status(404).json({ error: 'Introuvable.' }) })
})

const str = (v, max = 200) => String(v ?? '').trim().slice(0, max)
/** Identifiant de l'URL (/:id) ; un identifiant invalide donne 404 */
const idOf = (v, what = 'Élément') => { if (!isId(v)) throw new HttpError(404, `${what} introuvable.`); return Number(v) }
/** Motif LIKE pour chercher un téléphone : seulement si la recherche ressemble à un numéro (sinon « SKB-…3 » trouverait tous les numéros contenant 3). */
const phoneLike = (q) => { const d = /[a-z]/i.test(q) ? '' : normalizePhone(q); return d.length >= 3 ? `%${d}%` : '\u0001' }
/** Échappe % et _ dans une recherche LIKE */
const likeEsc = (s) => s.replace(/[\\%_]/g, (c) => '\\' + c)

// ================= PUBLIC =================
app.get('/api/public/info', async (_req, res) => res.json({
  address: await getSetting('salon_address'), phone: await getSetting('salon_phone'), cancelLimitMinutes: Number(await getSetting('cancel_limit_minutes')),
}))
// Avec ?date=&time= : chaque prestation indique si elle tient dans ce créneau (fits) selon sa durée.
app.get('/api/public/services', async (req, res) => {
  const { date, time } = req.query
  if (isDate(date) && /^\d{2}:\d{2}$/.test(time ?? '')) return res.json(await servicesAt(date, time))
  res.json(await all('SELECT id, name, price, duration_minutes AS duration FROM services WHERE is_active=1 ORDER BY sort_order, id'))
})
app.get('/api/public/month', async (req, res) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month ?? '')) throw new HttpError(400, 'Mois invalide.')
  res.json(await monthDays(req.query.month))
})
app.get('/api/public/slots', async (req, res) => {
  if (!isDate(req.query.date)) throw new HttpError(400, 'Date invalide.')
  res.json(await slotsFor(req.query.date, parseDuration(req.query.duration)))
})
app.post('/api/public/appointments', rateLimit(10, 10 * 60 * 1000), async (req, res) => {
  const { serviceId, date, startTime, firstName, phone } = req.body ?? {}
  const { id, clientId, ...r } = await createAppointment({ serviceId: Number(serviceId), date, startTime, firstName, phone })
  // L'écran de confirmation vaut connexion à « Mes RDV » : le client peut annuler ou modifier sans s'identifier.
  res.status(201).json({ ...r, sessionToken: await openClientSession(clientId) })
})
// ---- Espace client « Mes RDV » (§5.1, §7.4) ----
// Jeton de session transmis par l'en-tête Authorization et gardé en mémoire par la page : il disparaît
// au retour à l'accueil ou à la fermeture du navigateur. Expiration après 10 min d'inactivité.
app.post('/api/public/client/login', rateLimit(10, 10 * 60 * 1000), async (req, res) => {
  const { firstName, phone } = req.body ?? {}
  res.json(await clientLogin({ firstName: str(firstName, 50), phone: str(phone, 30) }))
})
async function clientAuth(req, _res, next) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')
  const s = m && await clientSession(m[1])
  if (!s) throw new HttpError(401, 'Votre session a expiré. Veuillez vous identifier de nouveau.')
  req.client = s
  next()
}
app.post('/api/public/client/logout', clientAuth, async (req, res) => { await clientLogout(req.client.tokenHash); res.json({ ok: true }) })
app.get('/api/public/client/appointments', clientAuth, async (req, res) => res.json({
  appointments: await clientAppointments(req.client.clientId), cancelLimitMinutes: Number(await getSetting('cancel_limit_minutes')),
}))
// Créneaux pour déplacer un RDV : le RDV lui-même ne bloque pas son propre créneau ni les créneaux voisins.
app.get('/api/public/client/appointments/:ref/slots', clientAuth, async (req, res) => {
  if (!isDate(req.query.date)) throw new HttpError(400, 'Date invalide.')
  const id = await clientAppointmentId(req.client.clientId, req.params.ref)
  res.json(await slotsFor(req.query.date, parseDuration(req.query.duration), id))
})
app.post('/api/public/client/appointments/:ref/modify', clientAuth, rateLimit(20, 10 * 60 * 1000), async (req, res) => {
  const id = await clientAppointmentId(req.client.clientId, req.params.ref)
  const { date, startTime, serviceId } = req.body ?? {}
  await modifyAppointmentByClient(id, { date, startTime, serviceId })
  res.json(await publicView(id))
})
app.post('/api/public/client/appointments/:ref/cancel', clientAuth, rateLimit(20, 10 * 60 * 1000), async (req, res) => {
  const id = await clientAppointmentId(req.client.clientId, req.params.ref)
  await cancelAppointment(id, false)
  res.json(await publicView(id))
})

// ================= ADMIN AUTH =================
const SESSION_MS = 8 * 3600 * 1000
const cookieOpts = { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: SESSION_MS / 1000, secure: !!process.env.VERCEL }

app.post('/api/admin/login', rateLimit(8, 15 * 60 * 1000), async (req, res) => {
  const { email, password } = req.body ?? {}
  const u = await get('SELECT * FROM admin_users WHERE email=?', str(email).toLowerCase())
  if (!u || !verifyPassword(String(password ?? ''), u.password_hash)) throw new HttpError(401, 'Identifiants incorrects.')
  const token = newToken()
  await run('INSERT INTO admin_sessions (token_hash, admin_id, expires_at) VALUES (?,?,?)', sha256(token), u.id, Date.now() + SESSION_MS)
  res.setCookie('skb_session', token, cookieOpts)
  res.json({ email: u.email })
})
async function auth(req, _res, next) {
  const t = req.cookies.skb_session
  if (t) {
    const s = await get('SELECT s.*, u.email FROM admin_sessions s JOIN admin_users u ON u.id=s.admin_id WHERE token_hash=?', sha256(t))
    if (s && s.expires_at > Date.now()) { req.admin = s; req.sessionHash = s.token_hash; return next() }
  }
  throw new HttpError(401, 'Authentification requise.')
}
app.post('/api/admin/logout', async (req, res) => {
  const t = req.cookies.skb_session
  if (t) await run('DELETE FROM admin_sessions WHERE token_hash=?', sha256(t))
  res.clearCookie('skb_session')
  res.json({ ok: true })
})
app.get('/api/admin/me', auth, (req, res) => res.json({ email: req.admin.email }))
app.use('/api/admin', auth) // tout ce qui suit est protégé (RG06)

app.post('/api/admin/password', rateLimit(10, 15 * 60 * 1000), async (req, res) => {
  const { current, next } = req.body ?? {}
  const u = await get('SELECT * FROM admin_users WHERE id=?', req.admin.admin_id)
  if (!verifyPassword(String(current ?? ''), u.password_hash)) throw new HttpError(400, 'Mot de passe actuel incorrect.')
  if (String(next ?? '').length < 10) throw new HttpError(400, 'Le nouveau mot de passe doit contenir au moins 10 caractères.')
  await run('UPDATE admin_users SET password_hash=? WHERE id=?', hashPassword(next), u.id)
  await run('DELETE FROM admin_sessions WHERE admin_id=? AND token_hash<>?', u.id, req.sessionHash)
  res.json({ ok: true })
})

// ---- Notifications (cloche) : le tableau de bord interroge cette route régulièrement ----
app.get('/api/admin/notifications', async (_req, res) => res.json({
  items: await all('SELECT * FROM notifications ORDER BY id DESC LIMIT 30'),
  unread: (await get('SELECT COUNT(*) AS c FROM notifications WHERE is_read=0')).c,
}))
app.post('/api/admin/notifications/read', async (_req, res) => { await run('UPDATE notifications SET is_read=1 WHERE is_read=0'); res.json({ ok: true }) })

// ---- Rendez-vous ----
const SELECT_APPT = `SELECT a.id, a.reference, a.client_id AS "clientId", a.service_id AS "serviceId", a.appointment_date AS date, a.start_time AS "startTime", a.end_time AS "endTime",
  a.price_at_booking AS price, a.status, a.source, a.created_at AS "createdAt", a.cancelled_at AS "cancelledAt",
  c.first_name AS "firstName", c.phone, c.is_blocked AS "clientBlocked", (c.archived_at IS NOT NULL) AS "clientArchived", s.name AS service
  FROM appointments a JOIN clients c ON c.id=a.client_id JOIN services s ON s.id=a.service_id`
const fmt = (a) => ({ ...a, phone: formatPhone(a.phone), clientBlocked: !!a.clientBlocked, clientArchived: !!a.clientArchived })

app.get('/api/admin/appointments', async (req, res) => {
  const w = [], p = []
  const { from, to, status, q } = req.query
  if (from) { w.push('a.appointment_date >= ?'); p.push(str(from, 10)) }
  if (to) { w.push('a.appointment_date <= ?'); p.push(str(to, 10)) }
  if (status) { w.push('a.status = ?'); p.push(str(status, 20)) }
  if (q) { const like = `%${likeEsc(str(q, 50))}%`; w.push('(c.first_name ILIKE ? OR c.phone LIKE ? OR a.reference ILIKE ?)'); p.push(like, phoneLike(str(q, 50)), like) }
  const rows = await all(`${SELECT_APPT} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY a.appointment_date, a.start_min LIMIT 2000`, ...p)
  res.json(rows.map(fmt))
})
app.post('/api/admin/appointments', async (req, res) => {
  const { serviceId, date, startTime, firstName, phone } = req.body ?? {}
  const { clientId, ...r } = await createAppointment({ serviceId: Number(serviceId), date, startTime, firstName, phone, source: 'admin' })
  res.status(201).json(r)
})
app.patch('/api/admin/appointments/:id', async (req, res) => {
  const id = idOf(req.params.id, 'Rendez-vous')
  const { date, startTime, serviceId, status } = req.body ?? {}
  await tx(async () => {
    const a = await get('SELECT * FROM appointments WHERE id=?', id)
    if (!a) throw new HttpError(404, 'Rendez-vous introuvable.')
    if (status && ['completed', 'no_show', 'confirmed'].includes(status) && !date && !startTime && !serviceId) {
      if (a.status === 'cancelled') throw new HttpError(409, 'Rendez-vous annulé.')
      await run('UPDATE appointments SET status=?, updated_at=skb_now() WHERE id=?', status, id)
      return log(id, a.reference, 'status', status)
    }
    if (a.status === 'cancelled') throw new HttpError(409, 'Un rendez-vous annulé ne peut pas être modifié.')
    if (serviceId && !isId(serviceId)) throw new HttpError(400, 'Prestation invalide.')
    const svc = await get('SELECT * FROM services WHERE id=?', serviceId ? Number(serviceId) : a.service_id)
    if (!svc) throw new HttpError(400, 'Prestation invalide.')
    const nd = date ?? a.appointment_date, ns = startTime ?? a.start_time
    if (!isDate(nd) || !/^\d{2}:\d{2}$/.test(ns)) throw new HttpError(400, 'Date ou heure invalide.')
    const sm = toMin(ns), em = sm + svc.duration_minutes
    const timeChanged = nd !== a.appointment_date || sm !== a.start_min || em !== a.end_min
    if (timeChanged) await checkRange(nd, sm, em, id)
    const price = svc.id !== a.service_id ? svc.price : a.price_at_booking
    try {
      await run('UPDATE appointments SET service_id=?, appointment_date=?, start_time=?, end_time=?, start_min=?, end_min=?, price_at_booking=?, updated_at=skb_now() WHERE id=?',
        svc.id, nd, ns, toTime(em), sm, em, price, id)
    } catch (e) { if (isSlotConflict(e)) throw new HttpError(409, 'Ce créneau est déjà réservé.'); throw e }
    await log(id, a.reference, 'modified', `${nd} ${ns} service ${svc.id}`)
  })
  res.json(fmt(await get(`${SELECT_APPT} WHERE a.id=?`, id)))
})
app.post('/api/admin/appointments/:id/cancel', async (req, res) => { await cancelAppointment(idOf(req.params.id, 'Rendez-vous'), true); res.json({ ok: true }) })
// Créneaux pour l'ajout / la modification d'un RDV par l'admin, selon la durée de la prestation choisie
app.get('/api/admin/slots', async (req, res) => {
  if (!isDate(req.query.date)) throw new HttpError(400, 'Date invalide.')
  res.json(await slotsFor(req.query.date, parseDuration(req.query.duration), isId(req.query.exclude) ? Number(req.query.exclude) : null))
})

// ---- Clients ----
// ?archived=1 : clients supprimés (archives) ; sinon clients actifs
app.get('/api/admin/clients', async (req, res) => {
  const q = str(req.query.q, 50)
  const archived = req.query.archived === '1'
  const rows = await all(`SELECT c.id, c.first_name AS "firstName", c.phone, c.is_blocked AS "isBlocked", c.archived_at AS "archivedAt", c.created_at AS "createdAt",
      (SELECT COUNT(*) FROM appointments WHERE client_id=c.id) AS appointments
    FROM clients c WHERE (c.archived_at IS NOT NULL) = ? AND (?='' OR c.first_name ILIKE ? OR c.name_key LIKE ? OR c.phone LIKE ?) ORDER BY lower(c.first_name), c.id LIMIT 1000`,
    archived, q, `%${likeEsc(q)}%`, `%${likeEsc(nameKey(q) || q)}%`, phoneLike(q))
  res.json(rows.map((r) => ({ ...r, phone: formatPhone(r.phone), isBlocked: !!r.isBlocked })))
})
app.get('/api/admin/clients/:id', async (req, res) => {
  const c = await get('SELECT id, first_name AS "firstName", phone, is_blocked AS "isBlocked", archived_at AS "archivedAt", created_at AS "createdAt" FROM clients WHERE id=?', idOf(req.params.id, 'Client'))
  if (!c) throw new HttpError(404, 'Client introuvable.')
  const history = await all(`${SELECT_APPT} WHERE a.client_id=? ORDER BY a.appointment_date DESC, a.start_min DESC`, c.id)
  res.json({ ...c, phone: formatPhone(c.phone), isBlocked: !!c.isBlocked, history: history.map(fmt) })
})
app.patch('/api/admin/clients/:id', async (req, res) => {
  const v = validateClientInput(req.body ?? {})
  try { await run('UPDATE clients SET first_name=?, name_key=?, phone=?, updated_at=skb_now() WHERE id=?', v.firstName, nameKey(v.firstName), v.phone, idOf(req.params.id, 'Client')) }
  catch (e) { if (e?.code === '23505') throw new HttpError(409, 'Un autre client porte déjà ce prénom avec ce numéro.'); throw e }
  res.json({ ok: true })
})
// Blocage (§7.4) : le client ne peut plus réserver ni modifier en ligne ; l'administrateur peut toujours lui ajouter un RDV.
app.post('/api/admin/clients/:id/block', async (req, res) => {
  const id = idOf(req.params.id, 'Client'), blocked = req.body?.blocked !== false
  const r = await run('UPDATE clients SET is_blocked=?, updated_at=skb_now() WHERE id=?', blocked ? 1 : 0, id)
  if (!r.changes) throw new HttpError(404, 'Client introuvable.')
  if (blocked) await run('DELETE FROM client_sessions WHERE client_id=?', id)
  res.json({ ok: true })
})
app.delete('/api/admin/clients/:id', async (req, res) => {
  const id = idOf(req.params.id, 'Client')
  await tx(async () => {
    const now = nowMontreal()
    const future = (await get("SELECT COUNT(*) AS c FROM appointments WHERE client_id=? AND status='confirmed' AND (appointment_date > ? OR (appointment_date = ? AND end_min > ?))", id, now.date, now.date, now.minutes)).c
    if (future) throw new HttpError(409, 'Ce client a des rendez-vous à venir. Annulez-les avant de le supprimer.')
    // Suppression = archivage : le client disparaît de la liste, son historique de réservations reste consultable (RG14).
    const r = await run('UPDATE clients SET archived_at=skb_now(), updated_at=skb_now() WHERE id=? AND archived_at IS NULL', id)
    if (!r.changes) throw new HttpError(404, 'Client introuvable ou déjà archivé.')
    await run('DELETE FROM client_sessions WHERE client_id=?', id)
  })
  res.json({ ok: true })
})
app.post('/api/admin/clients/:id/restore', async (req, res) => {
  const r = await run('UPDATE clients SET archived_at=NULL, updated_at=skb_now() WHERE id=? AND archived_at IS NOT NULL', idOf(req.params.id, 'Client'))
  if (!r.changes) throw new HttpError(404, 'Client introuvable ou non archivé.')
  res.json({ ok: true })
})

// ---- Disponibilités ----
app.get('/api/admin/hours', async (_req, res) => res.json((await all('SELECT weekday, is_open AS "isOpen", open_time AS "openTime", close_time AS "closeTime" FROM business_hours ORDER BY weekday')).map((h) => ({ ...h, isOpen: !!h.isOpen }))))
app.put('/api/admin/hours', async (req, res) => {
  const list = req.body
  if (!Array.isArray(list) || list.length !== 7) throw new HttpError(400, 'Horaires invalides.')
  await tx(async () => {
    for (const h of list) {
      if (!/^\d{2}:\d{2}$/.test(h.openTime) || !/^\d{2}:\d{2}$/.test(h.closeTime) || toMin(h.closeTime) > 1440 || toMin(h.openTime) >= toMin(h.closeTime)) throw new HttpError(400, "Heures d'ouverture invalides.")
      if (!(Number.isInteger(Number(h.weekday)) && h.weekday >= 0 && h.weekday <= 6)) throw new HttpError(400, 'Horaires invalides.')
      await run('UPDATE business_hours SET is_open=?, open_time=?, close_time=? WHERE weekday=?', h.isOpen ? 1 : 0, h.openTime, h.closeTime, Number(h.weekday))
    }
  }) // les réservations existantes ne sont jamais supprimées
  res.json({ ok: true })
})
app.get('/api/admin/blocks', async (req, res) => res.json(await all('SELECT id, block_date AS date, start_time AS "startTime", end_time AS "endTime", reason FROM blocked_slots WHERE block_date >= ? ORDER BY block_date, start_min', str(req.query.from, 10) || nowMontreal().date)))
app.post('/api/admin/blocks', async (req, res) => {
  const { date, endDate, startTime, endTime, reason } = req.body ?? {}
  const st = startTime ?? '00:00', et = endTime ?? '24:00'
  if (!isDate(date) || (endDate && !isDate(endDate)) || !/^\d{2}:\d{2}$/.test(st) || !/^\d{2}:\d{2}$/.test(et) || toMin(st) >= toMin(et) || toMin(et) > 1440) throw new HttpError(400, 'Période invalide.')
  const end = endDate || date
  if (end < date) throw new HttpError(400, 'La date de fin précède la date de début.')
  const dates = []
  for (let d = new Date(date + 'T12:00:00Z'); d.toISOString().slice(0, 10) <= end && dates.length < 366; d.setUTCDate(d.getUTCDate() + 1)) dates.push(d.toISOString().slice(0, 10))
  // Une seule requête pour toute la période
  await run(`INSERT INTO blocked_slots (block_date, start_time, end_time, start_min, end_min, reason)
    SELECT d, ?, ?, ?, ?, ? FROM unnest(?::text[]) AS d`, st, et, toMin(st), toMin(et), str(reason, 100), dates)
  res.status(201).json({ created: dates.length })
})
app.delete('/api/admin/blocks/:id', async (req, res) => { await run('DELETE FROM blocked_slots WHERE id=?', idOf(req.params.id)); res.json({ ok: true }) })
app.get('/api/admin/day', async (req, res) => { // vue d'un jour : créneaux libres / réservés / bloqués
  if (!isDate(req.query.date)) throw new HttpError(400, 'Date invalide.')
  const date = req.query.date
  const [s, appts, blocks] = await Promise.all([
    slotsFor(date),
    all(`${SELECT_APPT} WHERE a.appointment_date=? AND a.status<>'cancelled'`, date),
    all('SELECT * FROM blocked_slots WHERE block_date=?', date),
  ])
  res.json(s.slots.map((sl) => {
    const m = toMin(sl.time)
    const appt = appts.find((a) => toMin(a.startTime) < m + 60 && m < toMin(a.endTime))
    const block = blocks.find((b) => b.start_min < m + 60 && m < b.end_min)
    return { time: sl.time, state: appt ? 'booked' : block ? 'blocked' : sl.available ? 'free' : 'past', appointment: appt ? fmt(appt) : null, blockId: block?.id ?? null }
  }))
})

// ---- Prestations ----
app.get('/api/admin/services', async (_req, res) => res.json((await all('SELECT id, name, price, duration_minutes AS duration, is_active AS "isActive" FROM services ORDER BY sort_order, id')).map((s) => ({ ...s, isActive: !!s.isActive }))))
function svcInput(b) {
  const name = str(b?.name, 60), price = Number(b?.price), duration = Number(b?.duration)
  if (!name || !(price >= 0 && price < 1e6) || !Number.isInteger(duration) || duration < 15 || duration > 480) throw new HttpError(400, 'Prestation invalide (nom, tarif ≥ 0, durée 15–480 min).')
  return { name, price, duration }
}
app.post('/api/admin/services', async (req, res) => {
  const s = svcInput(req.body)
  const r = await run('INSERT INTO services (name, price, duration_minutes, sort_order) VALUES (?,?,?,(SELECT COALESCE(MAX(sort_order),0)+1 FROM services)) RETURNING id', s.name, s.price, s.duration)
  res.status(201).json({ id: r.rows[0].id })
})
app.patch('/api/admin/services/:id', async (req, res) => {
  const s = svcInput(req.body)
  await run('UPDATE services SET name=?, price=?, duration_minutes=?, is_active=? WHERE id=?', s.name, s.price, s.duration, req.body.isActive === false ? 0 : 1, idOf(req.params.id, 'Prestation'))
  res.json({ ok: true })
}) // pas de suppression physique : désactivation uniquement

// ---- Statistiques ----
app.get('/api/admin/dashboard', async (_req, res) => {
  const now = nowMontreal()
  const upcoming = "status='confirmed' AND (appointment_date > $1 OR (appointment_date = $1 AND end_min > $2))"
  const p = [now.date, now.minutes]
  const [stats, next] = await Promise.all([
    get(`SELECT
      COUNT(*) FILTER (WHERE appointment_date=$1 AND status<>'cancelled') AS today,
      COUNT(*) FILTER (WHERE ${upcoming}) AS upcoming,
      COUNT(*) FILTER (WHERE status='cancelled') AS cancelled,
      COALESCE(SUM(price_at_booking) FILTER (WHERE ${upcoming}), 0) AS "revenueBooked",
      COALESCE(SUM(price_at_booking) FILTER (WHERE status='completed'), 0) AS "revenueCollected",
      (SELECT COUNT(*) FROM clients WHERE archived_at IS NULL) AS clients
      FROM appointments`, ...p),
    all(`${SELECT_APPT} WHERE a.status='confirmed' AND (a.appointment_date > $1 OR (a.appointment_date = $1 AND a.end_min > $2)) ORDER BY a.appointment_date, a.start_min LIMIT 8`, ...p),
  ])
  res.json({ ...stats, next: next.map(fmt) })
})
app.get('/api/admin/stats', async (req, res) => {
  const from = str(req.query.from, 10) || '0000-01-01', to = str(req.query.to, 10) || '9999-12-31'
  const p = [from, to]
  const [counts, topServices, revenueByMonth] = await Promise.all([
    get(`SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status='confirmed') AS confirmed, COUNT(*) FILTER (WHERE status='completed') AS completed,
      COUNT(*) FILTER (WHERE status='cancelled') AS cancelled, COUNT(*) FILTER (WHERE status='no_show') AS "noShow"
      FROM appointments WHERE appointment_date BETWEEN $1 AND $2`, ...p),
    all(`SELECT s.name, COUNT(*) AS count, SUM(a.price_at_booking) AS revenue FROM appointments a JOIN services s ON s.id=a.service_id
      WHERE a.status<>'cancelled' AND a.appointment_date BETWEEN $1 AND $2 GROUP BY s.id ORDER BY count DESC`, ...p),
    all(`SELECT substr(appointment_date,1,7) AS month, SUM(CASE WHEN status<>'cancelled' THEN price_at_booking ELSE 0 END) AS booked,
      SUM(CASE WHEN status='completed' THEN price_at_booking ELSE 0 END) AS collected
      FROM appointments WHERE appointment_date BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 1 DESC`, ...p),
  ])
  res.json({ ...counts, topServices, revenueByMonth })
})
// ——— Photos de l'accueil ———
const MAX_PHOTOS = 60
app.get('/api/admin/photos', async (_req, res) => res.json({ items: await all(`SELECT ${PHOTO_COLS} FROM photos ORDER BY sort_order, id`), storage: storageMode() }))
app.post(PHOTO_UPLOAD, express.json({ limit: '4mb' }), async (req, res) => {
  const thumb = decodeImage(req.body?.thumb, 1024 * 1024, 'Vignette')
  const large = decodeImage(req.body?.large, 3 * 1024 * 1024, 'Grand format')
  if (Number((await get('SELECT COUNT(*) AS c FROM photos')).c) >= MAX_PHOTOS) throw new HttpError(400, `Maximum ${MAX_PHOTOS} photos : supprimez-en avant d'en ajouter.`)
  const [thumbUrl, largeUrl] = await Promise.all([saveFile(thumb), saveFile(large)])
  const r = await run('INSERT INTO photos (sort_order, thumb_url, large_url) VALUES ((SELECT COALESCE(MAX(sort_order), 0) + 1 FROM photos), ?, ?) RETURNING id', thumbUrl, largeUrl)
  res.json({ id: r.rows[0].id, thumb: thumbUrl, large: largeUrl })
})
app.put('/api/admin/photos/order', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : null
  if (!ids || ids.length > 500 || !ids.every(isId) || new Set(ids).size !== ids.length) throw new HttpError(400, 'Ordre invalide.')
  await tx(async () => { for (const [i, id] of ids.entries()) await run('UPDATE photos SET sort_order=? WHERE id=?', i + 1, Number(id)) })
  res.json({ ok: true })
})
app.delete('/api/admin/photos/:id', async (req, res) => {
  const r = await run('DELETE FROM photos WHERE id=? RETURNING thumb_url, large_url', idOf(req.params.id, 'Photo'))
  if (!r.rows[0]) throw new HttpError(404, 'Photo introuvable.')
  await Promise.all([removeFile(r.rows[0].thumb_url), removeFile(r.rows[0].large_url)])
  res.json({ ok: true })
})

app.get('/api/admin/logs', async (_req, res) => res.json(await all('SELECT * FROM appointments_logs ORDER BY id DESC LIMIT 200')))
app.get('/api/admin/export.csv', async (_req, res) => {
  const rows = await all(`${SELECT_APPT} ORDER BY a.appointment_date, a.start_min`)
  const esc = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"` }
  const head = ['Référence', 'Date', 'Début', 'Fin', 'Client', 'Téléphone', 'Prestation', 'Prix (CAD)', 'Statut', 'Source', 'Créé le']
  const csv = [head.map(esc).join(';'), ...rows.map((a) => [a.reference, a.date, a.startTime, a.endTime, a.firstName, formatPhone(a.phone), a.service, a.price, a.status, a.source, a.createdAt].map(esc).join(';'))].join('\r\n')
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', 'attachment; filename="reservations-sk-barber.csv"')
  res.send('\uFEFF' + csv)
})

// ---- Paramètres ----
app.get('/api/admin/settings', async (_req, res) => res.json({
  cancelLimitMinutes: Number(await getSetting('cancel_limit_minutes')), address: await getSetting('salon_address'), phone: await getSetting('salon_phone'),
  ntfyTopic: (await getSetting('ntfy_topic')) ?? '',
}))
app.put('/api/admin/settings', async (req, res) => {
  const m = Number(req.body?.cancelLimitMinutes)
  if (!(Number.isInteger(m) && m >= 0 && m <= 43200)) throw new HttpError(400, 'Délai invalide.')
  let topic
  if (typeof req.body.ntfyTopic === 'string') {
    topic = req.body.ntfyTopic.trim()
    if (!isValidTopic(topic)) throw new HttpError(400, 'Sujet ntfy invalide (lettres, chiffres, - et _ uniquement, 64 caractères max).')
  }
  await tx(async () => {
    await setSetting('cancel_limit_minutes', m); await setSetting('salon_address', str(req.body.address, 200)); await setSetting('salon_phone', str(req.body.phone, 30))
    if (topic !== undefined) await setSetting('ntfy_topic', topic)
  })
  res.json({ ok: true })
})
app.post('/api/admin/settings/ntfy-test', async (req, res) => {
  const t = String(req.body?.ntfyTopic ?? (await getSetting('ntfy_topic')) ?? '').trim()
  if (!t || !isValidTopic(t)) throw new HttpError(400, 'Renseignez un sujet ntfy valide.')
  if (!(await sendPush('Notification de test : votre téléphone recevra les nouveaux RDV, modifications et annulations.', { topic: t, tags: 'white_check_mark' })))
    throw new HttpError(502, "Envoi impossible vers ntfy. Réessayez dans un instant.")
  res.json({ ok: true })
})

app.use('/api', (_req, res) => res.status(404).json({ error: 'Introuvable.' }))
app.use((err, _req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  if (err instanceof DbUnavailable) { console.error('[db]', err.message); return res.status(503).json({ error: err.message }) }
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Requête invalide.' })
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Envoi trop volumineux.' })
  console.error(err)
  res.status(500).json({ error: 'Erreur interne du serveur.' })
})
