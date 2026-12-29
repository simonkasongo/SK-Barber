// Stockage des fichiers photo de la page d'accueil.
// • En ligne : Vercel Blob (store « Public » relié au projet Vercel → variable BLOB_READ_WRITE_TOKEN).
// • En développement (sans Blob) : dossier local <données>/uploads, servi par /api/public/photo-file/:name.
// Les photos arrivent déjà redimensionnées par le navigateur (sans métadonnées, donc sans position GPS) ;
// le serveur vérifie seulement leur format et leur taille.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { HttpError } from './util.js'

const blobConfigured = () => !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)
export const storageMode = () => (blobConfigured() ? 'blob' : process.env.VERCEL ? null : 'local')

export const localDir = () => {
  const base = process.env.SKB_DATA_DIR ? path.resolve(process.env.SKB_DATA_DIR)
    : process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'SKBarber') : path.join(os.homedir(), '.skbarber')
  return path.join(base, 'uploads')
}
export const LOCAL_PREFIX = '/api/public/photo-file/'
export const isLocalName = (s) => /^[a-f0-9]{32}\.(webp|jpg)$/.test(s)

/** Format de l'image d'après ses premiers octets (WebP ou JPEG seulement) */
function imageType(buf) {
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' }
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' }
  return null
}

/** Décode une image envoyée en base64 et vérifie son format et sa taille. */
export function decodeImage(b64, maxBytes, what) {
  if (typeof b64 !== 'string' || !b64 || b64.length > Math.ceil(maxBytes / 3) * 4 + 4) throw new HttpError(400, `${what} : image absente ou trop lourde.`)
  const buf = Buffer.from(b64, 'base64')
  const t = imageType(buf)
  if (!t || buf.length > maxBytes) throw new HttpError(400, `${what} : format non pris en charge (WebP ou JPEG attendu).`)
  return { buf, ...t }
}

/** Enregistre un fichier et renvoie son adresse publique. */
export async function saveFile({ buf, ext, type }) {
  const mode = storageMode()
  if (!mode) throw new HttpError(503, 'Stockage des photos non configuré : créez un Blob store « Public » dans Vercel (onglet Storage) et reliez-le au projet, puis redéployez.')
  const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`
  if (mode === 'local') {
    fs.mkdirSync(localDir(), { recursive: true })
    fs.writeFileSync(path.join(localDir(), name), buf)
    return LOCAL_PREFIX + name
  }
  const { put } = await import('@vercel/blob')
  try {
    // Nom aléatoire : une photo remplacée n'est jamais servie depuis un ancien cache → cache d'un an
    const r = await put(`photos/${name}`, buf, { access: 'public', contentType: type, cacheControlMaxAge: 31536000 })
    return r.url
  } catch (e) {
    console.error('[blob]', e)
    const priv = /private/i.test(String(e?.message))
    throw new HttpError(502, priv ? 'Le Blob store est « Private » : il doit être « Public » pour afficher les photos sur le site.' : "Envoi impossible vers Vercel Blob. Réessayez dans un instant.")
  }
}

/** Supprime un fichier (sans erreur s'il a déjà disparu). */
export async function removeFile(url) {
  try {
    if (url.startsWith(LOCAL_PREFIX)) {
      const name = url.slice(LOCAL_PREFIX.length)
      if (isLocalName(name)) fs.rmSync(path.join(localDir(), name), { force: true })
    } else if (blobConfigured()) {
      const { del } = await import('@vercel/blob')
      await del(url)
    }
  } catch (e) { console.error('[photos] suppression du fichier impossible', url, e?.message) }
}
