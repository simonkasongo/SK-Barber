// Agrandissement d'une photo : flèches gauche / droite pour parcourir toutes les photos, clic dans le vide pour fermer.
// Aussi : touches ← → et Échap, glisser le doigt sur la photo pour passer à la suivante / précédente.
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Photo } from '../lib/photos'

export default function PhotoLightbox({ photos, index, onIndex, onClose }: { photos: Photo[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const n = photos.length
  const go = (d: number) => onIndex((index + d + n) % n)
  const swipe = useRef<number | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowLeft') onIndex((index - 1 + n) % n)
      else if (e.key === 'ArrowRight') onIndex((index + 1) % n)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [index, n, onIndex, onClose])

  // Pas de défilement de la page derrière l'agrandissement
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o } }, [])

  // Précharge les photos voisines pour un passage instantané
  useEffect(() => { for (const d of [-1, 1]) { const img = new Image(); img.src = photos[(index + d + n) % n].large } }, [index, n, photos])

  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  const arrow = 'absolute top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-gold/40 bg-black/60 text-gold backdrop-blur transition hover:bg-black/80 active:scale-95'

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 px-14 py-10" onClick={onClose} role="dialog" aria-modal="true" aria-label={`Photo ${index + 1} sur ${n}`}>
      <img
        key={photos[index].n}
        src={photos[index].large}
        alt={`Photo ${index + 1} sur ${n}`}
        draggable={false}
        onClick={stop}
        onPointerDown={(e) => { swipe.current = e.clientX }}
        onPointerUp={(e) => { if (swipe.current !== null && Math.abs(e.clientX - swipe.current) > 40) go(e.clientX < swipe.current ? 1 : -1); swipe.current = null }}
        className="fade-up max-h-[82dvh] max-w-full select-none rounded-2xl border border-gold/30 object-contain shadow-[0_0_40px_rgba(0,0,0,.6)] [touch-action:pan-y]"
      />
      {n > 1 && <>
        <button className={`${arrow} left-2 sm:left-4`} onClick={(e) => { stop(e); go(-1) }} aria-label="Photo précédente"><ChevronLeft size={24} /></button>
        <button className={`${arrow} right-2 sm:right-4`} onClick={(e) => { stop(e); go(1) }} aria-label="Photo suivante"><ChevronRight size={24} /></button>
      </>}
      <p className="pointer-events-none absolute bottom-4 left-0 right-0 text-center text-sm text-neutral-400">{index + 1} / {n}</p>
    </div>,
    document.body,
  )
}
