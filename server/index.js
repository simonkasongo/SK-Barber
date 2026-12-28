// Serveur local (développement / production hors Vercel) : API + site compilé (dist).
// Sur Vercel, c'est api/index.js qui sert l'API et Vercel sert le site statique.
import express from 'express'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import app from './app.js'
import { init, databaseUrl } from './db.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dist = path.resolve(__dirname, '..', 'dist')
if (fs.existsSync(dist)) {
  app.use(express.static(dist))
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')))
}

await init()
const PORT = Number(process.env.PORT) || 3001
app.listen(PORT, () => console.log(`SK Barber API : http://localhost:${PORT} (base : ${databaseUrl() ? 'PostgreSQL distant (DATABASE_URL)' : 'PGlite locale'})`))
