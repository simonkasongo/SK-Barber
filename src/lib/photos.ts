// Photos du bandeau de la page d'accueil.
// • Gérées depuis l'admin (page « Photos ») : fichiers sur Vercel Blob, ordre en base.
// • Tant qu'aucune photo n'a été ajoutée dans l'admin, le site affiche les photos d'origine
//   intégrées au site (préparées par « npm run photos », dans l'ordre de leur numéro).
// thumb : vignette du bandeau · large : grand format, chargé seulement à l'ouverture de l'agrandissement.
import { useEffect, useState } from 'react'

const thumbs = import.meta.glob<string>('../assets/photos/*.webp', { eager: true, import: 'default' })
const larges = import.meta.glob<string>('../assets/photos/large/*.webp', { eager: true, import: 'default' })
const num = (file: string) => parseInt(file.split('/').pop() ?? '', 10)
const largeByNum = new Map(Object.entries(larges).map(([f, url]) => [num(f), url]))

/** n : identifiant unique de la photo (numéro du fichier d'origine, ou identifiant en base) */
export interface Photo { n: number; thumb: string; large: string }
export const bundledPhotos: Photo[] = Object.entries(thumbs)
  .map(([f, url]) => ({ n: num(f), thumb: url, large: largeByNum.get(num(f)) ?? url }))
  .filter((p) => !Number.isNaN(p.n))
  .sort((a, b) => a.n - b.n)

const CACHE_KEY = 'skb-photos'
const cached = (): Photo[] | null => {
  try { const v = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null'); return Array.isArray(v) && v.length ? v : null } catch { return null }
}
let request: Promise<Photo[]> | null = null
/** Liste à jour (une seule requête par visite) ; photos d'origine si la liste est vide ou indisponible. */
function fetchPhotos(): Promise<Photo[]> {
  request ??= fetch('/api/public/photos')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((list: { id: number; thumb: string; large: string }[]) => {
      const photos = list.map((p) => ({ n: p.id, thumb: p.thumb, large: p.large }))
      if (photos.length) localStorage.setItem(CACHE_KEY, JSON.stringify(photos)); else localStorage.removeItem(CACHE_KEY)
      return photos.length ? photos : bundledPhotos
    })
    .catch(() => { request = null; return cached() ?? bundledPhotos })
  return request
}
/** À appeler après une modification dans l'admin, pour que l'accueil recharge la liste. */
export const invalidatePhotos = () => { request = null }

/** Photos à afficher : la dernière liste connue tout de suite, puis la liste à jour. */
export function usePhotos(): Photo[] {
  const [photos, setPhotos] = useState<Photo[]>(() => cached() ?? bundledPhotos)
  useEffect(() => {
    let alive = true
    fetchPhotos().then((p) => { if (alive) setPhotos((cur) => (JSON.stringify(cur) === JSON.stringify(p) ? cur : p)) })
    return () => { alive = false }
  }, [])
  return photos
}
