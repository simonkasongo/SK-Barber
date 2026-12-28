// Photos de la page d'accueil (préparées par « npm run photos »), dans l'ordre de leur numéro.
// thumb : vignette du bandeau · large : grand format, chargé seulement à l'ouverture de l'agrandissement.
const thumbs = import.meta.glob<string>('../assets/photos/*.webp', { eager: true, import: 'default' })
const larges = import.meta.glob<string>('../assets/photos/large/*.webp', { eager: true, import: 'default' })
const num = (file: string) => parseInt(file.split('/').pop() ?? '', 10)
const largeByNum = new Map(Object.entries(larges).map(([f, url]) => [num(f), url]))

export interface Photo { n: number; thumb: string; large: string }
export const photos: Photo[] = Object.entries(thumbs)
  .map(([f, url]) => ({ n: num(f), thumb: url, large: largeByNum.get(num(f)) ?? url }))
  .filter((p) => !Number.isNaN(p.n))
  .sort((a, b) => a.n - b.n)
