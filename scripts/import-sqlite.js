// Importe l'ancienne base SQLite (version locale) dans PostgreSQL (Neon si DATABASE_URL est définie).
// Usage : npm run db:import-sqlite [-- chemin\vers\skbarber.db]
// Par défaut : %LOCALAPPDATA%\SKBarber\data\skbarber.db (ou ~/.skbarber/data/skbarber.db).
// Sécurité : refuse d'importer si la base de destination contient déjà des rendez-vous ou des clients.
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { get, run, tx, closeDb, nameKey, databaseUrl } from '../server/db.js'

const src = process.argv[2] ?? (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'SKBarber', 'data', 'skbarber.db') : path.join(os.homedir(), '.skbarber', 'data', 'skbarber.db'))
if (!fs.existsSync(src)) { console.error(`Base SQLite introuvable : ${src}`); process.exit(1) }
console.log(`Source : ${src}`)
console.log(`Destination : ${databaseUrl() ? 'PostgreSQL distant (DATABASE_URL)' : 'PGlite locale'}`)

const lite = new DatabaseSync(src, { readOnly: true })
const has = await get('SELECT (SELECT COUNT(*) FROM appointments) + (SELECT COUNT(*) FROM clients) AS n')
if (has.n > 0) { console.error('La base de destination contient déjà des clients ou des rendez-vous : import annulé.'); process.exit(1) }

// Ordre : parents avant enfants (clés étrangères). Les tables de paramétrage remplacent les valeurs par défaut.
const TABLES = ['services', 'clients', 'admin_users', 'business_hours', 'blocked_slots', 'appointments', 'appointments_logs', 'settings', 'notifications']
const cols = (t) => lite.prepare(`SELECT name FROM pragma_table_info('${t}')`).all().map((r) => r.name)

await tx(async () => {
  await run('DELETE FROM services'); await run('DELETE FROM business_hours'); await run('DELETE FROM admin_users')
  for (const t of TABLES) {
    const pgCols = new Set((await (async () => { const r = await run(`SELECT column_name FROM information_schema.columns WHERE table_name=?`, t); return r.rows.map((x) => x.column_name) })()))
    const srcCols = cols(t)
    const c = srcCols.filter((x) => pgCols.has(x))
    let rows = lite.prepare(`SELECT ${c.join(',')} FROM ${t}`).all()
    // Anciennes versions de la base : colonnes à reconstituer
    if (t === 'clients' && !srcCols.includes('name_key')) { c.push('name_key'); rows = rows.map((r) => ({ ...r, name_key: nameKey(r.first_name) })) }
    if (t === 'settings') rows = rows.flatMap((r) => r.key === 'cancel_limit_hours' ? [{ key: 'cancel_limit_minutes', value: String(Math.round(Number(r.value) * 60)) }] : r.key === 'schema_version' ? [] : [r])
    const conflict = t === 'settings' ? ' ON CONFLICT (key) DO UPDATE SET value=excluded.value' : ''
    for (const r of rows) await run(`INSERT INTO ${t} (${c.join(',')}) VALUES (${c.map(() => '?').join(',')})${conflict}`, ...c.map((k) => r[k]))
    if (pgCols.has('id') && t !== 'business_hours') await run(`SELECT setval(pg_get_serial_sequence('${t}','id'), GREATEST((SELECT MAX(id) FROM ${t}), 1))`)
    console.log(`  ${t} : ${rows.length} ligne(s)`)
  }
})
lite.close()
await closeDb()
console.log('Import terminé.')
