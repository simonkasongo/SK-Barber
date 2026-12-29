// Découpe le monogramme « SK » (S argent + K en peigne et ciseaux) du logo pour l'en-tête du site.
// Usage : node scripts/make-sk-mark.mjs   → src/assets/sk-mark.webp
// Le fond noir du logo est rendu transparent (le noir pur disparaît, les bords et reflets restent en semi-transparence).
import sharp from 'sharp'

const CROP = { left: 160, top: 10, width: 745, height: 392 } // zone du « SK » dans public/logo.jpg (1024×682)
const HEIGHT = 120 // px : 3× la hauteur affichée (40 px), net sur les écrans haute densité

const { data, info } = await sharp('public/logo.jpg').extract(CROP).resize({ height: HEIGHT }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
for (let i = 0; i < data.length; i += 4) {
  const m = Math.max(data[i], data[i + 1], data[i + 2])
  const a = Math.min(1, Math.max(0, (m - 10) / 55)) // noir (≤ 10) → transparent, ≥ 65 → opaque
  data[i + 3] = Math.round(a * 255)
  if (a > 0 && a < 1) for (let c = 0; c < 3; c++) data[i + c] = Math.min(255, Math.round(data[i + c] / a)) // couleur non assombrie sur les bords
}
await sharp(data, { raw: info }).webp({ quality: 90, alphaQuality: 90 }).toFile('src/assets/sk-mark.webp')
const m = await sharp('src/assets/sk-mark.webp').metadata()
console.log(`src/assets/sk-mark.webp : ${m.width}×${m.height}`)
