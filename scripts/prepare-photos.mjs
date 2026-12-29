// Prépare les photos du bandeau de la page d'accueil.
// Usage : npm run photos [-- dossier-source]   (par défaut : le dossier « Photos » à côté du dossier Code)
// • Les photos défilent dans l'ordre de leur numéro (1.jpg, 2.jpg, … 10.jpg).
// • Chaque photo est redressée, déclinée en vignette (480 px de haut, bandeau) et en grand format
//   (1280 px max, agrandissement), convertie en WebP et TOUTES ses métadonnées
//   sont supprimées (position GPS, modèle du téléphone, date) avant d'être publiées sur le site.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const src = path.resolve(process.argv[2] ?? path.join(root, '..', 'Photos'))
const out = path.join(root, 'src', 'assets', 'photos')
if (!fs.existsSync(src)) { console.error(`Dossier introuvable : ${src}`); process.exit(1) }

const files = fs.readdirSync(src).filter((f) => /^\d+\.(jpe?g|png|webp|heic|avif)$/i.test(f)).sort((a, b) => parseInt(a) - parseInt(b))
if (!files.length) { console.error(`Aucune photo numérotée (1.jpg, 2.jpg…) dans ${src}`); process.exit(1) }

fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(path.join(out, 'large'), { recursive: true })
let total = 0
for (const f of files) {
  const dest = path.join(out, `${parseInt(f)}.webp`)
  // rotate() applique l'orientation EXIF ; sharp n'écrit aucune métadonnée par défaut
  await sharp(path.join(src, f)).rotate().resize({ height: 480, withoutEnlargement: true }).webp({ quality: 74 }).toFile(dest)
  const big = path.join(out, 'large', path.basename(dest))
  await sharp(path.join(src, f)).rotate().resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toFile(big)
  const kb = Math.round(fs.statSync(dest).size / 1024), kbBig = Math.round(fs.statSync(big).size / 1024); total += kb + kbBig
  console.log(`  ${f} → ${path.basename(dest)} (vignette ${kb} Ko, grand format ${kbBig} Ko)`)
}
console.log(`${files.length} photo(s) prêtes (${total} Ko au total).`)
