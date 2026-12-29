// Découpe le monogramme « SK » (S + K en peigne et ciseaux) du logo pour l'en-tête du site, entièrement doré.
// Usage : node scripts/make-sk-mark.mjs   → src/assets/sk-mark.webp
// Le fond noir du logo est rendu transparent (le noir pur disparaît, les bords et reflets restent en semi-transparence)
// et tout le monogramme est recoloré en or (le S argent devient doré comme le K et le mot « Barber »).
import sharp from 'sharp'

const CROP = { left: 160, top: 10, width: 745, height: 392 } // zone du « SK » dans public/logo.jpg (1024×682)
const HEIGHT = 96 // px : 3× la hauteur affichée (32 px), net sur les écrans haute densité

// Dégradé or : sombre → or du site (#d4af37, comme « Barber ») → or clair, selon la luminosité du logo
const GOLD = [[0, [74, 54, 8]], [0.55, [212, 175, 55]], [0.85, [241, 215, 122]], [1, [255, 243, 176]]]
const gold = (l) => { for (let k = 1; k < GOLD.length; k++) { const [t1, c1] = GOLD[k], [t0, c0] = GOLD[k - 1]; if (l <= t1) { const f = (l - t0) / (t1 - t0); return c0.map((v, j) => v + (c1[j] - v) * f) } } return GOLD.at(-1)[1] }

const { data, info } = await sharp('public/logo.jpg').extract(CROP).resize({ height: HEIGHT }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
for (let i = 0; i < data.length; i += 4) {
  const m = Math.max(data[i], data[i + 1], data[i + 2])
  const a = Math.min(1, Math.max(0, (m - 10) / 55)) // noir (≤ 10) → transparent, ≥ 65 → opaque
  data[i + 3] = Math.round(a * 255)
  if (a === 0) continue
  // Luminosité perçue (couleur non assombrie sur les bords), puis teinte or
  const [r, g, b] = [0, 1, 2].map((c) => Math.min(255, data[i + c] / a))
  const l = Math.min(1, (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255)
  const [R, G, B] = gold(l)
  data[i] = Math.round(R); data[i + 1] = Math.round(G); data[i + 2] = Math.round(B)
}
await sharp(data, { raw: info }).webp({ quality: 90, alphaQuality: 90 }).toFile('src/assets/sk-mark.webp')
const m = await sharp('src/assets/sk-mark.webp').metadata()
console.log(`src/assets/sk-mark.webp : ${m.width}×${m.height}`)
