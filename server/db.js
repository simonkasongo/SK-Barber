// Base de données locale SQLite (module natif node:sqlite) — schéma conforme au cahier des charges §9
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Les données vivent HORS du dossier OneDrive : une synchronisation en cours d'écriture peut corrompre SQLite.
// Emplacement par défaut : %LOCALAPPDATA%\SKBarber\data (Windows) ou ~/.skbarber/data. Surchargeable par SKB_DATA_DIR.
const LEGACY_DIR = path.resolve(__dirname, '..', 'data')
const DEFAULT_DIR = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'SKBarber', 'data') : path.join(os.homedir(), '.skbarber', 'data')
export const DATA_DIR = process.env.SKB_DATA_DIR ? path.resolve(process.env.SKB_DATA_DIR) : DEFAULT_DIR
fs.mkdirSync(DATA_DIR, { recursive: true })
const DB_FILE = path.join(DATA_DIR, 'skbarber.db')

// Migration unique : copie cohérente de l'ancienne base (Code/data) vers le nouvel emplacement. L'ancienne n'est pas modifiée.
if (!process.env.SKB_DATA_DIR && !fs.existsSync(DB_FILE) && fs.existsSync(path.join(LEGACY_DIR, 'skbarber.db'))) {
  const legacy = new DatabaseSync(path.join(LEGACY_DIR, 'skbarber.db'))
  legacy.exec(`VACUUM INTO '${DB_FILE.replace(/'/g, "''")}'`)
  legacy.close()
  console.log(`Base copiée de ${LEGACY_DIR} vers ${DATA_DIR}. Vous pouvez supprimer l'ancien dossier après vérification.`)
}

export const db = new DatabaseSync(DB_FILE)
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')

/** Clé de comparaison d'un prénom : minuscules, sans accents ni espaces superflus (« Éloïse » = « eloise »). */
export const nameKey = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

db.exec(`
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  first_name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  phone TEXT NOT NULL,
  is_blocked INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,                        -- client « supprimé » : masqué mais historique conservé
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (phone, name_key)
);
CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  price REAL NOT NULL CHECK (price >= 0),
  duration_minutes INTEGER NOT NULL DEFAULT 60 CHECK (duration_minutes > 0),
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference TEXT NOT NULL UNIQUE,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
  appointment_date TEXT NOT NULL,          -- YYYY-MM-DD (heure de Montréal)
  start_time TEXT NOT NULL,                -- HH:MM
  end_time TEXT NOT NULL,                  -- HH:MM ("24:00" = minuit)
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL,
  price_at_booking REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled','completed','no_show')),
  source TEXT NOT NULL DEFAULT 'online',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  cancelled_at TEXT
);
-- RG10 : un seul rendez-vous actif par début de créneau, garanti par la base
CREATE UNIQUE INDEX IF NOT EXISTS ux_active_slot ON appointments(appointment_date, start_time) WHERE status <> 'cancelled';
-- §9 : aucun chevauchement entre RDV actifs, quelle que soit leur durée (garanti par la base, pas seulement par le code)
CREATE TRIGGER IF NOT EXISTS trg_appt_overlap_ins BEFORE INSERT ON appointments WHEN NEW.status <> 'cancelled'
BEGIN
  SELECT RAISE(ABORT, 'SLOT_OVERLAP') WHERE EXISTS (SELECT 1 FROM appointments WHERE appointment_date = NEW.appointment_date
    AND status <> 'cancelled' AND start_min < NEW.end_min AND NEW.start_min < end_min);
END;
CREATE TRIGGER IF NOT EXISTS trg_appt_overlap_upd BEFORE UPDATE OF appointment_date, start_min, end_min, status ON appointments WHEN NEW.status <> 'cancelled'
BEGIN
  SELECT RAISE(ABORT, 'SLOT_OVERLAP') WHERE EXISTS (SELECT 1 FROM appointments WHERE id <> NEW.id AND appointment_date = NEW.appointment_date
    AND status <> 'cancelled' AND start_min < NEW.end_min AND NEW.start_min < end_min);
END;
CREATE INDEX IF NOT EXISTS ix_appt_date ON appointments(appointment_date);
CREATE INDEX IF NOT EXISTS ix_appt_client ON appointments(client_id);

CREATE TABLE IF NOT EXISTS business_hours (
  weekday INTEGER PRIMARY KEY CHECK (weekday BETWEEN 0 AND 6), -- 0 = dimanche
  is_open INTEGER NOT NULL DEFAULT 1,
  open_time TEXT NOT NULL,
  close_time TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS blocked_slots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  block_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_block_date ON blocked_slots(block_date);
CREATE TABLE IF NOT EXISTS admin_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS client_sessions (
  token_hash TEXT PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  last_seen INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS appointments_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_id INTEGER,
  reference TEXT,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`)

// --- Migration : anciens clients identifiés par le seul téléphone → identité (prénom, téléphone) + blocage ---
// Permet à plusieurs personnes (ex. parent et enfant) de partager un numéro.
if (!db.prepare("SELECT 1 FROM pragma_table_info('clients') WHERE name='name_key'").get()) {
  db.exec('PRAGMA foreign_keys = OFF')
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`CREATE TABLE clients_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_name TEXT NOT NULL,
      name_key TEXT NOT NULL,
      phone TEXT NOT NULL,
      is_blocked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (phone, name_key)
    )`)
    const ins = db.prepare('INSERT INTO clients_v2 (id, first_name, name_key, phone, created_at, updated_at) VALUES (?,?,?,?,?,?)')
    for (const c of db.prepare('SELECT * FROM clients').all()) ins.run(c.id, c.first_name, nameKey(c.first_name), c.phone, c.created_at, c.updated_at)
    db.exec('DROP TABLE clients; ALTER TABLE clients_v2 RENAME TO clients; COMMIT')
  } catch (e) { db.exec('ROLLBACK'); throw e } finally { db.exec('PRAGMA foreign_keys = ON') }
}
db.exec('CREATE INDEX IF NOT EXISTS ix_clients_phone ON clients(phone)')
const hasColumn = (table, col) => !!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name=?`).get(col)
// Archivage des clients supprimés (historique conservé)
if (!hasColumn('clients', 'archived_at')) db.exec('ALTER TABLE clients ADD COLUMN archived_at TEXT')
// Plus de liens d'annulation : le client gère ses RDV dans « Mes RDV ». Suppression des anciennes colonnes de jetons.
db.exec('DROP INDEX IF EXISTS ux_token_hash')
for (const col of ['cancellation_token_hash', 'cancellation_token_enc']) if (hasColumn('appointments', col)) db.exec(`ALTER TABLE appointments DROP COLUMN ${col}`)

// --- Données initiales ---
const CATALOG = [['Coupe adulte', 25], ['Coupe + barbe', 35], ['Coupe enfant', 20], ['Contours', 10], ['Barbe', 10]]
const settingExists = (k) => !!db.prepare('SELECT 1 FROM settings WHERE key=?').get(k)
if (db.prepare('SELECT COUNT(*) c FROM services').get().c === 0) {
  const ins = db.prepare('INSERT INTO services (name, price, duration_minutes, sort_order) VALUES (?,?,60,?)')
  CATALOG.forEach(([n, p], i) => ins.run(n, p, i))
  db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('catalog_v2','1')").run()
} else if (!settingExists('catalog_v2')) {
  // Grille tarifaire v2 (cahier des charges §4.5) : ne touche que les tarifs encore à leur valeur d'origine.
  db.prepare("UPDATE services SET price=25 WHERE name='Coupe adulte' AND price=30").run()
  db.prepare("UPDATE services SET price=10 WHERE name='Contours' AND price=15").run()
  if (!db.prepare("SELECT 1 FROM services WHERE name='Barbe'").get()) {
    db.prepare("INSERT INTO services (name, price, duration_minutes, sort_order) VALUES ('Barbe', 10, 60, (SELECT COALESCE(MAX(sort_order),0)+1 FROM services))").run()
  }
  db.prepare("INSERT INTO settings (key, value) VALUES ('catalog_v2','1')").run()
}
if (db.prepare('SELECT COUNT(*) c FROM business_hours').get().c === 0) {
  const ins = db.prepare('INSERT INTO business_hours (weekday, is_open, open_time, close_time) VALUES (?,?,?,?)')
  for (let d = 0; d < 7; d++) ins.run(d, 1, d >= 4 ? '19:00' : '08:00', '24:00') // jeu-ven-sam : 19 h ; reste : 8 h ; fermeture minuit
}
const defaults = {
  cancel_limit_minutes: '60', // délai minimal avant le RDV pour annuler/modifier en ligne
  salon_address: '870 Rue St Jean-Bosco, Québec, QC G1V 2W7',
  salon_phone: '367-380-1756',
  ntfy_topic: '', // sujet ntfy pour les notifications sur le téléphone de l'admin ('' = désactivé)
}
db.prepare("DELETE FROM settings WHERE key='client_login_requires_reference'").run() // réglage retiré : « Mes RDV » = prénom + téléphone
{ // migration : délai d'annulation en heures → minutes
  const h = db.prepare("SELECT value FROM settings WHERE key='cancel_limit_hours'").get()
  if (h) { db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('cancel_limit_minutes', ?)").run(String(Math.round(Number(h.value) * 60))); db.prepare("DELETE FROM settings WHERE key='cancel_limit_hours'").run() }
}
for (const [k, v] of Object.entries(defaults)) db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?,?)').run(k, v)

export const getSetting = (k) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value
export const setSetting = (k, v) => db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v))

/** Exécute fn dans une transaction exclusive (sérialise les réservations concurrentes). */
let pending = null // actions à lancer après COMMIT (ex. notification téléphone)

/** Exécute cb après la validation de la transaction en cours (immédiatement hors transaction). */
export function afterCommit(cb) { if (pending) pending.push(cb); else cb() }

export function tx(fn) {
  db.exec('BEGIN IMMEDIATE')
  pending = []
  let todo = []
  try {
    const r = fn()
    db.exec('COMMIT')
    todo = pending
    return r
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  } finally {
    pending = null
    for (const cb of todo) { try { cb() } catch (err) { console.error(err) } }
  }
}
