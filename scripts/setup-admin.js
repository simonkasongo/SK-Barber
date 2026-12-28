// Création / réinitialisation sécurisée du compte administrateur (procédure locale)
// Usage : npm run admin:setup -- email@exemple.com   (le mot de passe est demandé sans écho)
import readline from 'node:readline'
import { db } from '../server/db.js'
import { hashPassword } from '../server/util.js'

const email = (process.argv[2] ?? '').trim().toLowerCase()
if (!email.includes('@')) { console.error('Usage : npm run admin:setup -- email@exemple.com'); process.exit(1) }

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
rl._writeToOutput = function (s) { if (this._muted) { if (s.includes('\n')) this.output.write('\n') } else this.output.write(s) }
const ask = (q) => new Promise((r) => { rl.question(q, r); rl._muted = true })

const pw = process.env.SKB_ADMIN_PASSWORD ?? (await ask('Mot de passe (10 caractères min.) : '))
rl.close()
if (pw.length < 10) { console.error('Mot de passe trop court.'); process.exit(1) }
const ex = db.prepare('SELECT id FROM admin_users WHERE email=?').get(email)
if (ex) { db.prepare('UPDATE admin_users SET password_hash=? WHERE id=?').run(hashPassword(pw), ex.id); db.exec('DELETE FROM admin_sessions'); console.log('Mot de passe réinitialisé.') }
else { db.prepare('INSERT INTO admin_users (email, password_hash) VALUES (?,?)').run(email, hashPassword(pw)); console.log('Compte administrateur créé.') }
