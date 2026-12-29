// Création / réinitialisation sécurisée du compte administrateur
// Usage : npm run admin:setup -- email@exemple.com   (le mot de passe est demandé sans écho)
// Avec DATABASE_URL (fichier .env ou variable d'environnement), le compte est créé dans la base Neon de production.
import readline from 'node:readline'
import { get, run, closeDb, databaseUrl } from '../server/db.js'
import { hashPassword } from '../server/util.js'

const email = (process.argv[2] ?? '').trim().toLowerCase()
if (!email.includes('@')) { console.error('Usage : npm run admin:setup -- email@exemple.com'); process.exit(1) }

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
rl._writeToOutput = function (s) { if (this._muted) { if (s.includes('\n')) this.output.write('\n') } else this.output.write(s) }
const ask = (q) => new Promise((r) => { rl.question(q, r); rl._muted = true })

const pw = process.env.SKB_ADMIN_PASSWORD ?? (await ask('Mot de passe (10 caractères min.) : '))
rl.close()
if (pw.length < 10) { console.error('Mot de passe trop court.'); process.exit(1) }
console.log(`Base : ${databaseUrl() ? 'PostgreSQL distant (DATABASE_URL)' : 'PGlite locale'}`)
const ex = await get('SELECT id FROM admin_users WHERE email=?', email)
if (ex) { await run('UPDATE admin_users SET password_hash=? WHERE id=?', hashPassword(pw), ex.id); await run('DELETE FROM admin_sessions'); console.log('Mot de passe réinitialisé.') }
else { await run('INSERT INTO admin_users (email, password_hash) VALUES (?,?)', email, hashPassword(pw)); console.log('Compte administrateur créé.') }
await closeDb()
