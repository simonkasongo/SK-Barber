// Découpe le monogramme « SK » (S + K en peigne et ciseaux) du logo pour l'en-tête du site, en or et blanc brillant.
// Usage : node scripts/make-sk-mark.mjs   → src/assets/sk-mark.webp
// Le fond noir du logo est rendu transparent (le noir pur disparaît, les bords et reflets restent en semi-transparence)
// et tout le monogramme est recoloré en or, traversé de reflets blancs en diagonale (comme le mot « Barber », voir .text-gold-shine).
import sharp from 'sharp'

const CROP = { left: 160, top: 10, width: 745, height: 392 } // zone du « SK » dans public/logo.jpg (1024×682)
const HEIGHT = 96 // px : 3× la hauteur affichée (32 px), net sur les écrans haute densité

// Dégradé or : sombre → or du site (#d4af37, comme « Barber ») → or clair, selon la luminosité du logo
const GOLD = [[0, [74, 54, 8]], [0.55, [212, 175, 55]], [0.85, [241, 215, 122]], [1, [255, 243, 176]]]
// Blanc brillant : gris clair → blanc pur (le relief du logo reste visible)
const WHITE = [[0, [96, 92, 80]], [0.45, [236, 233, 222]], [0.7, [255, 255, 255]], [1, [255, 255, 255]]]
// Reflets blancs en diagonale : [centre, demi-largeur], en fraction de la largeur
const SHINES = [[0.26, 0.17], [0.74, 0.19]]
const SLANT = 0.35 // inclinaison des reflets
const shine = (x, y, w, h) => { const u = (x + (y - h / 2) * SLANT) / w; return Math.max(...SHINES.map(([c, r]) => { const d = Math.min(1, Math.abs(u - c) / r); return (1 + Math.cos(Math.PI * d)) / 2 })) }
const ramp = (stops, l) => { for (let k = 1; k < stops.length; k++) { const [t1, c1] = stops[k], [t0, c0] = stops[k - 1]; if (l <= t1) { const f = (l - t0) / (t1 - t0); return c0.map((v, j) => v + (c1[j] - v) * f) } } return stops.at(-1)[1] }

const { data, info } = await sharp('public/logo.jpg').extract(CROP).resize({ height: HEIGHT }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
for (let i = 0; i < data.length; i += 4) {
  const m = Math.max(data[i], data[i + 1], data[i + 2])
  const a = Math.min(1, Math.max(0, (m - 10) / 55)) // noir (≤ 10) → transparent, ≥ 65 → opaque
  data[i + 3] = Math.round(a * 255)
  if (a === 0) continue
  // Luminosité perçue (couleur non assombrie sur les bords), puis mélange or / blanc selon la position
  const [r, g, b] = [0, 1, 2].map((c) => Math.min(255, data[i + c] / a))
  const l = Math.min(1, (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255)
  const px = i / 4, w = shine(px % info.width, Math.floor(px / info.width), info.width, info.height)
  const au = ramp(GOLD, l), wh = ramp(WHITE, l)
  const [R, G, B] = au.map((v, c) => v + (wh[c] - v) * w)
  data[i] = Math.round(R); data[i + 1] = Math.round(G); data[i + 2] = Math.round(B)
}
await sharp(data, { raw: info }).webp({ quality: 90, alphaQuality: 90 }).toFile('src/assets/sk-mark.webp')
const m = await sharp('src/assets/sk-mark.webp').metadata()
console.log(`src/assets/sk-mark.webp : ${m.width}×${m.height}`)
