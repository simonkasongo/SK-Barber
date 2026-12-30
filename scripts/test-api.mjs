// Tests d'acceptation API (T03, T05, T07, T09–T14, « Mes RDV », blocage, durées, archivage + limites). Usage : npm test
// Tourne sur une base temporaire : les données réelles ne sont jamais touchées.
// Base PostgreSQL embarquée (PGlite) temporaire : DATABASE_URL est volontairement ignorée.
// Pour tester sur un vrai serveur PostgreSQL (base VIDE, jamais la production) : SKB_TEST_DATABASE_URL=postgresql://… npm test
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skb-'))
if (process.env.SKB_TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.SKB_TEST_DATABASE_URL
else delete process.env.DATABASE_URL
Object.assign(process.env, { SKB_DATA_DIR: dir, SKB_TEST: '1', SKB_ADMIN_PASSWORD: 'motdepasse-test-1' })
const setup = spawnSync('node', ['scripts/setup-admin.js', 'a@b.ca'], { env: process.env, stdio: 'inherit' })
if (setup.status !== 0) process.exit(1)
// Serveur dans ce processus (PGlite n'accepte qu'un seul processus à la fois sur une base)
const { default: app } = await import('../server/app.js')
const srv = await new Promise((r) => { const s = app.listen(3999, () => r(s)) })
const B = 'http://localhost:3999/api'
let cookie = ''
const call = async (m, p, body, token) => {
  const headers = { 'Content-Type': 'application/json', cookie }
  if (token) headers.Authorization = `Bearer ${token}`
  const r = await fetch(B + p, { method: m, headers, body: body ? JSON.stringify(body) : undefined })
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]
  return { status: r.status, data: await r.json().catch(() => ({})) }
}
const addDays = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const firstSlot = (d) => (new Date(d + 'T12:00:00Z').getUTCDay() >= 4 ? 19 : 8)
const hh = (h) => `${String(h).padStart(2, '0')}:00`
let ok = 0
const t = async (name, fn) => { try { await fn(); ok++; console.log('✓', name) } catch (e) { console.log('✗', name, '\n  ', e.message); process.exitCode = 1 } }
const login = (body) => call('POST', '/public/client/login', body)

try {
  const date = addDays(10)
  const first = hh(firstSlot(date))
  const person = { firstName: 'Éloïse', phone: '514-555-0100' }
  let ref, id, ses

  await t('T14 admin refusé sans session', async () => assert.equal((await call('GET', '/admin/appointments')).status, 401))
  await t('Grille tarifaire v2 (Coupe adulte 25, Contours 10, Barbe 10)', async () => {
    const s = (await call('GET', '/public/services')).data
    const price = (n) => s.find((x) => x.name === n)?.price
    assert.equal(price('Coupe adulte'), 25); assert.equal(price('Contours'), 10); assert.equal(price('Barbe'), 10); assert.equal(price('Coupe + barbe'), 35)
  })
  await t('T03 créneaux du jour (24:00 exclu, dernier = 23:00)', async () => {
    const r = (await call('GET', `/public/slots?date=${date}`)).data
    assert.equal(r.slots[0].time, first); assert.equal(r.slots.at(-1).time, '23:00')
  })
  await t('T07 réservation + prix conservé + référence, sans lien', async () => {
    const r = await call('POST', '/public/appointments', { serviceId: 2, date, startTime: first, ...person })
    assert.equal(r.status, 201); assert.equal(r.data.price, 35); assert.match(r.data.reference, /^SKB-[A-Z0-9]{6}$/); assert.equal(r.data.token, undefined)
    ref = r.data.reference
  })
  await t('T05 créneau réservé refusé', async () => assert.equal((await call('POST', '/public/appointments', { serviceId: 1, date, startTime: first, firstName: 'X', phone: '5145550101' })).status, 409))
  await t('T13 concurrence : une seule réservation', async () => {
    const res = await Promise.all(Array.from({ length: 8 }, (_, i) => call('POST', '/public/appointments', { serviceId: 1, date, startTime: '23:00', firstName: 'C' + i, phone: '51455502' + String(i).padStart(2, '0') })))
    assert.equal(res.filter((r) => r.status === 201).length, 1)
  })
  await t('Limite de minuit : 23:00 ok, 00:00 impossible', async () => {
    const s = (await call('GET', `/public/slots?date=${date}`)).data.slots
    assert.equal(s.find((x) => x.time === '23:00').available, false)
    assert.equal((await call('POST', '/public/appointments', { serviceId: 1, date, startTime: '24:00', ...person })).status, 409)
  })
  await t('RG09 date passée refusée', async () => assert.equal((await call('POST', '/public/appointments', { serviceId: 1, date: addDays(-1), startTime: '10:00', ...person })).status, 409))
  await t('Validation téléphone', async () => assert.equal((await call('POST', '/public/appointments', { serviceId: 1, date, startTime: '22:00', firstName: 'A', phone: '12' })).status, 400))

  // ---- Espace « Mes RDV » ----
  await t('Confirmation = connecté : le jeton reçu à la réservation permet de voir, modifier puis annuler', async () => {
    const d = addDays(16), h0 = firstSlot(d)
    const r = await call('POST', '/public/appointments', { serviceId: 1, date: d, startTime: hh(h0), firstName: 'Conf', phone: '5145550500' })
    assert.equal(r.status, 201); assert.match(r.data.sessionToken, /^[\w-]{20,}$/); assert.equal(r.data.id, undefined)
    const tok = r.data.sessionToken, p = `/public/client/appointments/${r.data.reference}`
    assert.equal((await call('GET', '/public/client/appointments', null, tok)).data.appointments.length, 1)
    assert.equal((await call('POST', p + '/modify', { date: d, startTime: hh(h0 + 1), serviceId: 1 }, tok)).status, 200)
    assert.equal((await call('POST', p + '/cancel', {}, tok)).status, 200)
    assert.equal((await call('GET', '/public/client/appointments', null, tok)).data.appointments.length, 0)
    assert.equal((await call('POST', '/public/client/logout', {}, tok)).status, 200)
    assert.equal((await call('GET', '/public/client/appointments', null, tok)).status, 401)
  })
  await t('Mes RDV : mauvaises informations refusées (message générique)', async () => {
    const a = await login({ firstName: 'Autre', phone: person.phone })
    const b = await login({ firstName: person.firstName, phone: '5145559999' })
    for (const r of [a, b]) assert.equal(r.status, 401)
    assert.equal(a.data.error, b.data.error)
  })
  await t('Mes RDV : identification par prénom + téléphone seulement (accents, majuscules, format ignorés)', async () => {
    const r = await login({ firstName: '  eloise ', phone: '+1 (514) 555-0100' })
    assert.equal(r.status, 200); assert.equal(r.data.firstName, 'Éloïse'); ses = r.data.token
    const l = await call('GET', '/public/client/appointments', null, ses)
    assert.equal(l.status, 200); assert.equal(l.data.appointments.length, 1); assert.equal(l.data.appointments[0].reference, ref)
  })
  await t('Mes RDV : sans session ou jeton invalide → 401', async () => {
    assert.equal((await call('GET', '/public/client/appointments')).status, 401)
    assert.equal((await call('GET', '/public/client/appointments', null, 'x'.repeat(43))).status, 401)
  })
  await t('Numéro partagé : chaque prénom a son propre espace', async () => {
    const d = addDays(13), r = await call('POST', '/public/appointments', { serviceId: 3, date: d, startTime: hh(firstSlot(d)), firstName: 'Léo', phone: person.phone })
    assert.equal(r.status, 201)
    assert.equal((await call('GET', '/public/client/appointments', null, ses)).data.appointments.length, 1) // Éloïse ne voit pas le RDV de Léo
    const leo = await login({ firstName: 'Léo', phone: person.phone })
    assert.equal(leo.status, 200)
    assert.equal((await call('POST', `/public/client/appointments/${ref}/cancel`, {}, leo.data.token)).status, 404) // ni n'agit sur celui d'Éloïse
  })

  await t('T10 connexion admin', async () => {
    assert.equal((await call('POST', '/admin/login', { email: 'a@b.ca', password: 'mauvais' })).status, 401)
    assert.equal((await call('POST', '/admin/login', { email: 'a@b.ca', password: 'motdepasse-test-1' })).status, 200)
    const l = (await call('GET', '/admin/appointments')).data; assert.ok(l.length >= 3); id = l.find((a) => a.reference === ref).id
  })
  await t('T12 tarif modifié, ancien prix conservé', async () => {
    await call('PATCH', '/admin/services/2', { name: 'Coupe + barbe', price: 40, duration: 60, isActive: true })
    assert.equal((await call('GET', '/public/services')).data.find((s) => s.id === 2).price, 40)
    assert.equal((await call('GET', '/admin/appointments')).data.find((a) => a.id === id).price, 35)
  })
  await t('T11 créneau bloqué non réservable', async () => {
    assert.equal((await call('POST', '/admin/blocks', { date, startTime: '22:00', endTime: '23:00' })).status, 201)
    assert.equal((await call('POST', '/public/appointments', { serviceId: 1, date, startTime: '22:00', firstName: 'Z', phone: '5145550199' })).status, 409)
  })
  await t('Fermeture exceptionnelle de journée', async () => {
    const d2 = addDays(12); await call('POST', '/admin/blocks', { date: d2 })
    assert.equal((await call('GET', '/public/month?month=' + d2.slice(0, 7))).data.find((d) => d.date === d2).open, false)
  })
  await t('Modification admin : vérifie la disponibilité', async () => assert.equal((await call('PATCH', `/admin/appointments/${id}`, { startTime: '22:00' })).status, 409))
  await t('Mes RDV : modification par le client', async () => {
    assert.equal((await call('POST', `/public/client/appointments/${ref}/modify`, { date, startTime: '22:00', serviceId: 1 }, ses)).status, 409) // bloqué
    const d3 = addDays(11), t3 = hh(firstSlot(d3) + 1)
    const r = await call('POST', `/public/client/appointments/${ref}/modify`, { date: d3, startTime: t3, serviceId: 1 }, ses)
    assert.equal(r.status, 200); assert.equal(r.data.date, d3); assert.equal(r.data.price, 25)
    assert.equal((await call('GET', `/public/slots?date=${date}`)).data.slots[0].available, true) // ancien créneau libéré
  })

  // ---- Blocage d'un client ----
  await t('Client bloqué : réservation et modification en ligne refusées, RDV admin permis', async () => {
    const c = (await call('GET', '/admin/clients?q=eloise')).data[0]
    assert.equal((await call('POST', `/admin/clients/${c.id}/block`, { blocked: true })).status, 200)
    assert.equal((await call('GET', '/public/client/appointments', null, ses)).status, 401) // sessions fermées
    const d = addDays(14), s = hh(firstSlot(d))
    const r = await call('POST', '/public/appointments', { serviceId: 1, date: d, startTime: s, firstName: 'Autre prénom', phone: person.phone })
    assert.equal(r.status, 403) // le blocage vise le numéro : changer de prénom ne suffit pas
    assert.equal((await call('POST', '/admin/appointments', { serviceId: 1, date: d, startTime: s, ...person })).status, 201)
    assert.equal((await call('GET', `/admin/clients/${c.id}`)).data.isBlocked, true)
    await call('POST', `/admin/clients/${c.id}/block`, { blocked: false })
    ses = (await login({ ...person })).data.token
    assert.ok(ses)
  })

  await t('T09 annulation → créneau libéré, double annulation refusée', async () => {
    const d3 = addDays(11), t3 = hh(firstSlot(d3) + 1)
    assert.equal((await call('POST', `/public/client/appointments/${ref}/cancel`, {}, ses)).status, 200)
    assert.equal((await call('POST', `/public/client/appointments/${ref}/cancel`, {}, ses)).status, 409)
    assert.equal((await call('GET', `/public/slots?date=${d3}`)).data.slots.find((x) => x.time === t3).available, true)
    assert.equal((await call('GET', '/public/client/appointments', null, ses)).data.appointments.some((a) => a.reference === ref), false)
  })
  await t('Mes RDV : déconnexion invalide la session', async () => {
    assert.equal((await call('POST', '/public/client/logout', {}, ses)).status, 200)
    assert.equal((await call('GET', '/public/client/appointments', null, ses)).status, 401)
  })
  await t('Notifications : cloche admin alimentée + sujet ntfy (admin seulement, validé)', async () => {
    const n = (await call('GET', '/admin/notifications')).data
    assert.ok(n.items.some((x) => x.message.startsWith('Nouveau RDV')))
    assert.ok(n.items.some((x) => x.message.startsWith('RDV annulé : ')))
    const s = (await call('GET', '/admin/settings')).data
    assert.equal(s.ntfyTopic, '')
    assert.equal((await call('PUT', '/admin/settings', { ...s, ntfyTopic: 'mauvais sujet/../' })).status, 400)
    assert.equal((await call('PUT', '/admin/settings', { ...s, ntfyTopic: 'sk-test_123' })).status, 200)
    assert.equal((await call('GET', '/admin/settings')).data.ntfyTopic, 'sk-test_123')
    assert.equal((await call('GET', '/public/info')).data.ntfyTopic, undefined)
    await call('PUT', '/admin/settings', { ...s, ntfyTopic: '' })
  })

  // ---- Prestations de durée différente de 60 min ----
  // Jour ouvrant à 8 h (dimanche à mercredi) : sinon un RDV de 90 min placé 4 h après l'ouverture dépasserait minuit
  const d5 = [18, 19, 20, 21].map(addDays).find((d) => firstSlot(d) === 8), S = firstSlot(d5)
  await t('Durée 90 min : créneaux et prestations calculés selon la durée', async () => {
    assert.equal((await call('PATCH', '/admin/services/5', { name: 'Barbe', price: 10, duration: 90, isActive: true })).status, 200)
    assert.equal((await call('POST', '/public/appointments', { serviceId: 1, date: d5, startTime: hh(S + 2), firstName: 'Voisin', phone: '5145550300' })).status, 201)
    const fit = (await call('GET', `/public/services?date=${d5}&time=${hh(S + 1)}`)).data
    assert.equal(fit.find((s) => s.id === 5).fits, false) // 90 min déborderait sur le RDV suivant
    assert.equal(fit.find((s) => s.id === 1).fits, true)
    assert.equal((await call('GET', `/public/services?date=${d5}&time=23:00`)).data.find((s) => s.id === 5).fits, false) // dépasserait minuit
    const sl = (await call('GET', `/public/slots?date=${d5}&duration=90`)).data.slots
    assert.equal(sl.find((x) => x.time === hh(S + 1)).available, false)
    assert.equal(sl.find((x) => x.time === hh(S + 3)).available, true)
    assert.equal(sl.find((x) => x.time === '23:00').available, false)
    assert.equal((await call('POST', '/public/appointments', { serviceId: 5, date: d5, startTime: hh(S + 1), firstName: 'Long', phone: '5145550301' })).status, 409)
  })
  await t('Durée 90 min : un RDV long bloque le créneau suivant, mais pas pour lui-même', async () => {
    const r = await call('POST', '/public/appointments', { serviceId: 5, date: d5, startTime: hh(S + 4), firstName: 'Long', phone: '5145550301' })
    assert.equal(r.status, 201); assert.equal(r.data.endTime, `${String(S + 5).padStart(2, '0')}:30`)
    assert.equal((await call('GET', `/public/slots?date=${d5}`)).data.slots.find((x) => x.time === hh(S + 5)).available, false)
    const tok = (await login({ firstName: 'Long', phone: '5145550301' })).data.token
    const own = (await call('GET', `/public/client/appointments/${r.data.reference}/slots?date=${d5}&duration=90`, null, tok)).data.slots
    assert.equal(own.find((x) => x.time === hh(S + 4)).available, true)
    assert.equal(own.find((x) => x.time === hh(S + 5)).available, true) // se décaler d'une heure chevauche seulement lui-même
    const m = await call('POST', `/public/client/appointments/${r.data.reference}/modify`, { date: d5, startTime: hh(S + 5), serviceId: 5 }, tok)
    assert.equal(m.status, 200); assert.equal(m.data.startTime, hh(S + 5))
  })
  await t('Base de données : chevauchement refusé même hors du code (déclencheur)', async () => {
    const { get, run } = await import('../server/db.js')
    const a = await get("SELECT * FROM appointments WHERE appointment_date=? AND status<>'cancelled' ORDER BY start_min LIMIT 1", d5)
    await assert.rejects(run(`INSERT INTO appointments (reference, client_id, service_id, appointment_date, start_time, end_time, start_min, end_min, price_at_booking)
      VALUES ('SKB-TEST01', ?, 1, ?, '00:00', '00:00', ?, ?, 1)`, a.client_id, d5, a.start_min + 30, a.start_min + 90), /SLOT_OVERLAP/)
  })

  // ---- Suppression = archivage ----
  await t('Supprimer un client l\'archive : historique conservé, restauration possible', async () => {
    const d = addDays(16), r = await call('POST', '/public/appointments', { serviceId: 1, date: d, startTime: hh(firstSlot(d)), firstName: 'Archie', phone: '5145550400' })
    const c = (await call('GET', '/admin/clients?q=archie')).data[0]
    assert.equal((await call('DELETE', `/admin/clients/${c.id}`)).status, 409) // RDV à venir
    const found = (await call('GET', `/admin/appointments?q=${r.data.reference}`)).data
    assert.equal(found.length, 1) // une référence ne doit pas trouver les téléphones qui contiennent ses chiffres
    const aid = found[0].id
    await call('POST', `/admin/appointments/${aid}/cancel`, {})
    assert.equal((await call('DELETE', `/admin/clients/${c.id}`)).status, 200)
    assert.equal((await call('GET', '/admin/clients?q=archie')).data.length, 0)
    assert.equal((await call('GET', '/admin/clients?q=archie&archived=1')).data.length, 1)
    const h = (await call('GET', `/admin/clients/${c.id}`)).data
    assert.ok(h.archivedAt); assert.equal(h.history.length, 1)
    assert.equal((await call('GET', '/admin/appointments?q=archie')).data[0].clientArchived, true)
    assert.equal((await login({ firstName: 'Archie', phone: '5145550400' })).status, 401)
    assert.equal((await call('POST', `/admin/clients/${c.id}/restore`, {})).status, 200)
    assert.equal((await call('GET', '/admin/clients?q=archie')).data.length, 1)
    await call('DELETE', `/admin/clients/${c.id}`)
    const d2 = addDays(17)
    assert.equal((await call('POST', '/public/appointments', { serviceId: 1, date: d2, startTime: hh(firstSlot(d2)), firstName: 'archie', phone: '5145550400' })).status, 201)
    const back = (await call('GET', '/admin/clients?q=archie')).data
    assert.equal(back.length, 1); assert.equal(back[0].id, c.id); assert.equal(back[0].appointments, 2) // réactivé, même fiche
  })
  await t('CSV export', async () => { const r = await fetch(B + '/admin/export.csv', { headers: { cookie } }); assert.ok((await r.text()).includes('SKB-')) })
  await t('Admin : tableau de bord, statistiques, vue du jour, journaux, horaires, réglages', async () => {
    const d = (await call('GET', '/admin/dashboard')).data
    for (const k of ['today', 'upcoming', 'cancelled', 'clients', 'revenueBooked', 'revenueCollected']) assert.equal(typeof d[k], 'number', k)
    assert.ok(Array.isArray(d.next) && d.next.length > 0 && d.next[0].firstName && d.next[0].startTime)
    const s = (await call('GET', '/admin/stats')).data
    assert.equal(typeof s.total, 'number'); assert.equal(typeof s.noShow, 'number'); assert.ok(s.total > 0)
    assert.equal(typeof s.topServices[0].count, 'number'); assert.match(s.revenueByMonth[0].month, /^\d{4}-\d{2}$/)
    const day = (await call('GET', `/admin/day?date=${date}`)).data
    assert.ok(day.some((x) => x.state === 'booked' && x.appointment?.firstName))
    assert.ok((await call('GET', '/admin/logs')).data.length > 0)
    const hours = (await call('GET', '/admin/hours')).data
    assert.equal(hours.length, 7); assert.equal(typeof hours[0].isOpen, 'boolean')
    assert.equal((await call('PUT', '/admin/hours', hours)).status, 200)
    const st = (await call('GET', '/admin/settings')).data
    assert.equal((await call('PUT', '/admin/settings', { ...st, cancelLimitMinutes: 90 })).status, 200)
    assert.equal((await call('GET', '/public/info')).data.cancelLimitMinutes, 90)
    const svc = await call('POST', '/admin/services', { name: 'Test', price: 12.5, duration: 30 })
    assert.equal(svc.status, 201); assert.equal(typeof svc.data.id, 'number')
    assert.equal((await call('PATCH', `/admin/services/${svc.data.id}`, { name: 'Test', price: 12.5, duration: 30, isActive: false })).status, 200)
    assert.ok((await call('GET', '/admin/services')).data.some((x) => x.id === svc.data.id && x.isActive === false))
    assert.equal((await call('GET', '/admin/clients/abc')).status, 404)
    assert.equal((await call('POST', '/admin/appointments/99999999999/cancel', {})).status, 404)
    assert.equal((await call('GET', '/public/month?month=2027-13')).status, 400)
    const month = (await call('GET', `/public/month?month=${date.slice(0, 7)}`)).data
    assert.ok(month.length >= 28 && month.some((x) => x.open))
  })
  await t('Photos : ajout (WebP/JPEG), ordre, suppression, accès public et protections', async () => {
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(40, 7)]).toString('base64')
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 3)]).toString('base64')
    assert.deepEqual((await call('GET', '/public/photos')).data, [])
    const admin = await call('GET', '/admin/photos'); assert.equal(admin.data.storage, 'local')
    const a = await call('POST', '/admin/photos', { thumb: webp, large: webp }); assert.equal(a.status, 200, JSON.stringify(a.data))
    const b = await call('POST', '/admin/photos', { thumb: jpeg, large: jpeg }); assert.equal(b.status, 200)
    assert.match(b.data.large, /\.jpg$/)
    assert.equal((await call('POST', '/admin/photos', { thumb: Buffer.from('<svg/>').toString('base64'), large: webp })).status, 400)
    assert.equal((await call('POST', '/admin/photos', { thumb: webp })).status, 400)
    assert.deepEqual((await call('GET', '/public/photos')).data.map((x) => x.id), [a.data.id, b.data.id])
    // Le fichier est servi, avec un cache long
    const f = await fetch('http://localhost:3999' + a.data.thumb); assert.equal(f.status, 200); assert.match(f.headers.get('cache-control'), /immutable/)
    assert.equal((await fetch('http://localhost:3999/api/public/photo-file/..%2F..%2Fsecret.webp')).status, 404)
    assert.equal((await call('PUT', '/admin/photos/order', { ids: [b.data.id, a.data.id] })).status, 200)
    assert.deepEqual((await call('GET', '/public/photos')).data.map((x) => x.id), [b.data.id, a.data.id])
    assert.equal((await call('PUT', '/admin/photos/order', { ids: [1, 1] })).status, 400)
    assert.equal((await call('DELETE', '/admin/photos/' + b.data.id)).status, 200)
    assert.equal((await fetch('http://localhost:3999' + b.data.thumb)).status, 404) // fichier supprimé
    assert.equal((await call('DELETE', '/admin/photos/' + b.data.id)).status, 404)
    assert.deepEqual((await call('GET', '/public/photos')).data.map((x) => x.id), [a.data.id])
    // Les petites requêtes restent limitées à 50 Ko ailleurs
    assert.equal((await call('POST', '/admin/services', { name: 'x'.repeat(60000), price: 1, duration: 60 })).status, 413)
  })
  await t('Déconnexion admin invalide la session', async () => { await call('POST', '/admin/logout', {}); assert.equal((await call('GET', '/admin/me')).status, 401) })
} finally {
  srv.close()
  await (await import('../server/db.js')).closeDb()
  console.log(`\n${ok} tests réussis`)
}
