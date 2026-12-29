import crypto from 'node:crypto'

export const TZ = 'America/Montreal'

/** Date/heure actuelles à Montréal : { date:'YYYY-MM-DD', minutes:number } */
export function nowMontreal() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date()).map((p) => [p.type, p.value]),
  )
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

export const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
export const toTime = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00Z'))
export const weekdayOf = (date) => new Date(date + 'T12:00:00Z').getUTCDay()

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex')
export const newToken = () => crypto.randomBytes(32).toString('base64url')

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function newReference() {
  let r = ''
  for (const b of crypto.randomBytes(6)) r += ALPHABET[b % ALPHABET.length]
  return 'SKB-' + r
}
/** « skb 7kq2m9 », « 7KQ2M9 » ou « SKB-7KQ2M9 » → « SKB-7KQ2M9 » */
export function normalizeReference(s) {
  const r = String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^SKB/, '')
  return r ? 'SKB-' + r : ''
}

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16)
  return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`
}
export function verifyPassword(pw, stored) {
  const [, salt, hash] = stored.split('$')
  const test = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64)
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'))
}

export const normalizePhone = (p) => {
  const d = String(p).replace(/\D/g, '')
  return d.length === 11 && d.startsWith('1') ? d.slice(1) : d // indicatif +1 retiré
}
export function formatPhone(digits) {
  return digits.length === 10 ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : digits
}

/** Limiteur de requêtes simple en mémoire (clé = IP par défaut) */
const limiters = []
export function rateLimit(max, windowMs, keyOf = (req) => req.ip) {
  const hits = new Map()
  limiters.push({ hits, windowMs })
  const limit = process.env.SKB_TEST ? max * 100 : max
  return (req, res, next) => {
    const now = Date.now()
    const key = keyOf(req)
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs)
    if (arr.length >= limit) return res.status(429).json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' })
    arr.push(now)
    hits.set(key, arr)
    next()
  }
}
/** Oublie les entrées expirées des limiteurs (évite une croissance infinie de la mémoire). */
export function sweepRateLimits() {
  const now = Date.now()
  for (const { hits, windowMs } of limiters) for (const [k, arr] of hits) if (!arr.some((t) => now - t < windowMs)) hits.delete(k)
}

/** Identifiant entier valide pour une colonne INTEGER PostgreSQL */
export const isId = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n <= 2147483647 }

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

/** Délai en minutes → « 30 min », « 1 h », « 1 h 30 ». */
export const fmtDelay = (m) => { m = Math.round(Number(m) || 0); const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`) : `${r} min` }
