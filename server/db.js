// Base de données PostgreSQL — schéma conforme au cahier des charges §9
// • Production (Vercel) : Neon, via la variable d'environnement DATABASE_URL.
// • Développement / tests sans DATABASE_URL : PGlite (vrai PostgreSQL embarqué) dans un dossier local.
import { AsyncLocalStorage } from 'node:async_hooks'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** Clé de comparaison d'un prénom : minuscules, sans accents ni espaces superflus (« Éloïse » = « eloise »). */
export const nameKey = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// ---------------------------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------------------------
let backend // { query(runner, sql, params), tx(fn), close() }

/**
 * Adresse de la base : DATABASE_URL, sinon POSTGRES_URL, sinon toute variable *_URL contenant une adresse postgres://
 * (l'intégration Neon de Vercel peut utiliser un préfixe personnalisé, ex. STORAGE_URL).
 */
export function databaseUrl() {
  const isPg = (v) => /^postgres(ql)?:\/\//.test(v ?? '')
  for (const k of ['DATABASE_URL', 'POSTGRES_URL']) if (isPg(process.env[k])) return process.env[k]
  const k = Object.keys(process.env).sort().find((k) => /_URL$/.test(k) && !/UNPOOLED|NON_POOLING|^SKB_TEST/.test(k) && isPg(process.env[k]))
  return k ? process.env[k] : null
}

/** Erreur de configuration / connexion à la base, avec un message compréhensible */
export class DbUnavailable extends Error {}

async function openBackend() {
  const url = databaseUrl()
  if (!url && process.env.VERCEL) {
    throw new DbUnavailable('Base de données non configurée : la variable DATABASE_URL est absente. Connectez la base Neon au projet (Vercel → Storage), puis redéployez.')
  }
  if (url) {
    const { default: pg } = await import('pg')
    pg.types.setTypeParser(20, Number) // COUNT(*) / BIGINT → nombre JS
    pg.types.setTypeParser(1700, Number) // NUMERIC → nombre JS
    const pool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 15_000 })
    if (process.env.VERCEL) { const { attachDatabasePool } = await import('@vercel/functions'); attachDatabasePool(pool) }
    return {
      query: (runner, sql, params) => (runner ?? pool).query(sql, params),
      async tx(fn) {
        const c = await pool.connect()
        try {
          await c.query('BEGIN')
          await c.query('SELECT pg_advisory_xact_lock(4242)') // sérialise les écritures (équivalent de BEGIN IMMEDIATE)
          const r = await fn(c)
          await c.query('COMMIT')
          return r
        } catch (e) {
          await c.query('ROLLBACK').catch(() => {})
          throw e
        } finally { c.release() }
      },
      close: () => pool.end(),
    }
  }
  // Pas de DATABASE_URL : base PostgreSQL locale (PGlite) hors du dossier OneDrive (une synchro en cours d'écriture peut la corrompre).
  const defaultDir = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'SKBarber', 'pgdata') : path.join(os.homedir(), '.skbarber', 'pgdata')
  const dir = process.env.SKB_DATA_DIR ? path.join(path.resolve(process.env.SKB_DATA_DIR), 'pgdata') : defaultDir
  fs.mkdirSync(dir, { recursive: true })
  const { PGlite } = await import('@electric-sql/pglite')
  const db = new PGlite(dir)
  return {
    query: (runner, sql, params) => (runner ?? db).query(sql, params),
    tx: (fn) => db.transaction(fn), // PGlite : une seule connexion, transactions déjà sérialisées
    close: () => db.close(),
  }
}

// ---------------------------------------------------------------------------------------------
// Requêtes : les « ? » sont convertis en $1, $2… ; dans une transaction, la connexion de la transaction est utilisée.
// ---------------------------------------------------------------------------------------------
const als = new AsyncLocalStorage()

function toPg(sql) {
  let n = 0, out = '', inStr = false
  for (const ch of sql) {
    if (ch === "'") inStr = !inStr
    out += !inStr && ch === '?' ? `$${++n}` : ch
  }
  return out
}

let ready = null
/** Ouvre la connexion et crée/actualise le schéma (une fois par instance). */
export function init() {
  return (ready ??= (async () => {
    backend = await openBackend()
    try { await migrate() } catch (e) {
      await backend.close?.().catch(() => {})
      if (e instanceof DbUnavailable) throw e
      console.error('[db] connexion / schéma :', e)
      // Message sans secret : seul le type d'erreur est donné
      const why = e?.code === '28P01' ? 'identifiants refusés (mot de passe incorrect dans DATABASE_URL)'
        : e?.code === '3D000' ? 'base introuvable (nom de base incorrect dans DATABASE_URL)'
        : ['ENOTFOUND', 'EAI_AGAIN'].includes(e?.code) ? 'serveur introuvable (adresse incorrecte dans DATABASE_URL)'
        : /timeout|ETIMEDOUT|ECONNREFUSED/i.test(`${e?.code} ${e?.message}`) ? 'serveur injoignable' : `erreur ${e?.code ?? 'inconnue'}`
      throw new DbUnavailable(`Base de données inaccessible : ${why}.`)
    }
  })().catch((e) => { ready = null; throw e instanceof DbUnavailable ? e : new DbUnavailable(`Base de données inaccessible : ${e?.message ?? e}`) }))
}

async function exec(sql, params = []) {
  await init()
  const store = als.getStore()
  if (!store) return backend.query(null, toPg(sql), params)
  // Dans une transaction, une seule connexion : les requêtes lancées en parallèle (Promise.all) passent l'une après l'autre.
  const p = store.queue.then(() => backend.query(store.client, toPg(sql), params))
  store.queue = p.catch(() => {})
  return p
}
/** Toutes les lignes */
export const all = async (sql, ...params) => (await exec(sql, params)).rows
/** Première ligne (ou undefined) */
export const get = async (sql, ...params) => (await exec(sql, params)).rows[0]
/** Écriture : { changes, rows } (ajoutez RETURNING id pour récupérer l'identifiant) */
export const run = async (sql, ...params) => { const r = await exec(sql, params); return { changes: r.rowCount ?? r.affectedRows ?? 0, rows: r.rows } }

/** Exécute cb après la validation de la transaction en cours (immédiatement hors transaction). */
export function afterCommit(cb) {
  const store = als.getStore()
  if (store) store.pending.push(cb); else cb()
}

/** Exécute fn dans une transaction exclusive (sérialise les réservations concurrentes). */
export async function tx(fn) {
  await init()
  if (als.getStore()) return fn() // déjà dans une transaction
  const pending = []
  const r = await backend.tx((client) => als.run({ client, pending, queue: Promise.resolve() }, fn))
  for (const cb of pending) { try { await cb() } catch (err) { console.error(err) } }
  return r
}

export async function closeDb() { if (ready) { await ready; await backend.close(); ready = null } }

export const getSetting = async (k) => (await get('SELECT value FROM settings WHERE key=?', k))?.value
export const setSetting = (k, v) => run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v))

// ---------------------------------------------------------------------------------------------
// Schéma (idempotent) + données initiales
// ---------------------------------------------------------------------------------------------
// Les dates techniques restent du texte « AAAA-MM-JJ HH:MM:SS » (UTC), comme dans la version SQLite.
const SCHEMA = `
CREATE OR REPLACE FUNCTION skb_now() RETURNS text LANGUAGE sql AS $$ SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') $$;

CREATE TABLE IF NOT EXISTS clients (
  id SERIAL PRIMARY KEY,
  first_name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  phone TEXT NOT NULL,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,                        -- client « supprimé » : masqué mais historique conservé
  created_at TEXT NOT NULL DEFAULT skb_now(),
  updated_at TEXT NOT NULL DEFAULT skb_now(),
  UNIQUE (phone, name_key)
);
CREATE INDEX IF NOT EXISTS ix_clients_phone ON clients(phone);
CREATE TABLE IF NOT EXISTS services (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  price DOUBLE PRECISION NOT NULL CHECK (price >= 0),
  duration_minutes INTEGER NOT NULL DEFAULT 60 CHECK (duration_minutes > 0),
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS appointments (
  id SERIAL PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
  appointment_date TEXT NOT NULL,          -- YYYY-MM-DD (heure de Montréal)
  start_time TEXT NOT NULL,                -- HH:MM
  end_time TEXT NOT NULL,                  -- HH:MM ("24:00" = minuit)
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL,
  price_at_booking DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled','completed','no_show')),
  source TEXT NOT NULL DEFAULT 'online',
  created_at TEXT NOT NULL DEFAULT skb_now(),
  updated_at TEXT NOT NULL DEFAULT skb_now(),
  cancelled_at TEXT
);
-- RG10 : un seul rendez-vous actif par début de créneau, garanti par la base
CREATE UNIQUE INDEX IF NOT EXISTS ux_active_slot ON appointments(appointment_date, start_time) WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS ix_appt_date ON appointments(appointment_date);
CREATE INDEX IF NOT EXISTS ix_appt_client ON appointments(client_id);
-- §9 : aucun chevauchement entre RDV actifs, quelle que soit leur durée (garanti par la base, pas seulement par le code)
CREATE OR REPLACE FUNCTION skb_appt_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'cancelled' AND EXISTS (SELECT 1 FROM appointments WHERE id <> NEW.id AND appointment_date = NEW.appointment_date
      AND status <> 'cancelled' AND start_min < NEW.end_min AND NEW.start_min < end_min) THEN
    RAISE EXCEPTION 'SLOT_OVERLAP';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER trg_appt_overlap BEFORE INSERT OR UPDATE OF appointment_date, start_min, end_min, status ON appointments
  FOR EACH ROW EXECUTE FUNCTION skb_appt_overlap();

CREATE TABLE IF NOT EXISTS business_hours (
  weekday INTEGER PRIMARY KEY CHECK (weekday BETWEEN 0 AND 6), -- 0 = dimanche
  is_open INTEGER NOT NULL DEFAULT 1,
  open_time TEXT NOT NULL,
  close_time TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS blocked_slots (
  id SERIAL PRIMARY KEY,
  block_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT skb_now()
);
CREATE INDEX IF NOT EXISTS ix_block_date ON blocked_slots(block_date);
CREATE TABLE IF NOT EXISTS admin_users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT skb_now()
);
CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS client_sessions (
  token_hash TEXT PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  last_seen BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS appointments_logs (
  id SERIAL PRIMARY KEY,
  appointment_id INTEGER,
  reference TEXT,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT skb_now()
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- Photos du bandeau de la page d'accueil (fichiers sur Vercel Blob, ordre d'affichage ici)
CREATE TABLE IF NOT EXISTS photos (
  id SERIAL PRIMARY KEY,
  sort_order INTEGER NOT NULL DEFAULT 0,
  thumb_url TEXT NOT NULL,
  large_url TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT skb_now()
);
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT skb_now()
);
`
const SCHEMA_VERSION = '2' // 2 : table photos
const CATALOG = [['Coupe adulte', 25], ['Coupe + barbe', 35], ['Coupe enfant', 20], ['Contours', 10], ['Barbe', 10]]
const DEFAULTS = {
  cancel_limit_minutes: '60', // délai minimal avant le RDV pour annuler/modifier en ligne
  salon_address: '870 Rue St Jean-Bosco, Québec, QC G1V 2W7',
  salon_phone: '367-380-1756',
  ntfy_topic: '', // sujet ntfy pour les notifications sur le téléphone de l'admin ('' = désactivé)
}

async function migrate() {
  // Démarrage rapide : schéma déjà à jour (une seule requête par démarrage d'instance)
  try {
    const v = await backend.query(null, "SELECT value FROM settings WHERE key='schema_version'")
    if (v.rows[0]?.value === SCHEMA_VERSION) return
  } catch { /* table absente : première installation */ }

  await backend.tx(async (c) => {
    const q = (sql, p) => backend.query(c, toPg(sql), p)
    await q('SELECT pg_advisory_xact_lock(4243)') // deux démarrages simultanés ne créent pas le schéma en même temps
    for (const stmt of splitSql(SCHEMA)) await q(stmt)
    if ((await q('SELECT COUNT(*) AS c FROM services')).rows[0].c === 0) {
      for (const [i, [n, p]] of CATALOG.entries()) await q('INSERT INTO services (name, price, duration_minutes, sort_order) VALUES (?,?,60,?)', [n, p, i])
    }
    if ((await q('SELECT COUNT(*) AS c FROM business_hours')).rows[0].c === 0) {
      for (let d = 0; d < 7; d++) await q('INSERT INTO business_hours (weekday, is_open, open_time, close_time) VALUES (?,?,?,?)', [d, 1, d >= 4 ? '19:00' : '08:00', '24:00']) // jeu-ven-sam : 19 h ; reste : 8 h ; fermeture minuit
    }
    for (const [k, v] of Object.entries(DEFAULTS)) await q('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT (key) DO NOTHING', [k, v])
    await q("INSERT INTO settings (key, value) VALUES ('schema_version', ?) ON CONFLICT (key) DO UPDATE SET value=excluded.value", [SCHEMA_VERSION])
  })
}

/** Découpe le schéma en instructions (les corps $$…$$ des fonctions restent entiers). */
function splitSql(sql) {
  const out = []
  let cur = '', dollar = false
  for (const line of sql.split('\n')) {
    if (/^\s*--/.test(line) && !dollar) continue
    cur += line + '\n'
    dollar = ((line.match(/\$\$/g) ?? []).length % 2 === 1) !== dollar
    if (!dollar && /;\s*$/.test(line)) { out.push(cur.trim()); cur = '' }
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}
