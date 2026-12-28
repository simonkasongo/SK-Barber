// Bandeau de photos qui défile lentement et en continu (page d'accueil).
// • Toucher / glisser le doigt dessus : le défilement s'arrête, puis reprend 2 s après le relâchement.
// • Toucher (sans glisser) ou cliquer une photo : agrandissement avec flèches (PhotoLightbox).
import { useEffect, useRef, useState } from 'react'
import { photos } from '../lib/photos'
import PhotoLightbox from './PhotoLightbox'

const RESUME_MS = 2000
const SWIPE_PX = 8 // au-delà, c'est un glissement et non un toucher

export default function PhotoMarquee({ className = '' }: { className?: string }) {
  const [held, setHeld] = useState(false) // doigt / souris posé, ou reprise en attente
  const [open, setOpen] = useState<number | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const start = useRef<{ x: number; y: number } | null>(null)
  const moved = useRef(false)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  if (!photos.length) return null

  const pause = () => { window.clearTimeout(timer.current); setHeld(true) }
  const resumeLater = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setHeld(false), RESUME_MS) }
  const release = () => { if (start.current) { start.current = null; resumeLater() } }

  // La liste est affichée deux fois : quand la première moitié est sortie, l'animation repart sans saut visible.
  const loop = [...photos, ...photos]
  return (
    <>
      <div
        className={`marquee w-full overflow-hidden [touch-action:pan-y] ${className}`}
        style={{ ['--marquee-duration' as string]: `${photos.length * 6}s` }}
        aria-label="Photos du salon SK-Barber"
        onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY }; moved.current = false; pause() }}
        onPointerMove={(e) => { if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > SWIPE_PX) moved.current = true }}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={release}
      >
        <div className="marquee-track flex w-max gap-3" style={{ animationPlayState: held || open !== null ? 'paused' : 'running' }}>
          {loop.map((p, i) => (
            <button
              key={i}
              type="button"
              tabIndex={i < photos.length ? 0 : -1}
              aria-hidden={i >= photos.length || undefined}
              aria-label={`Agrandir la photo ${(i % photos.length) + 1}`}
              onClick={() => { if (!moved.current) setOpen(i % photos.length) }}
              className="shrink-0 cursor-zoom-in rounded-xl focus-visible:outline-2 focus-visible:outline-gold"
            >
              <img
                src={p.thumb}
                alt=""
                draggable={false}
                loading={i < 6 ? 'eager' : 'lazy'}
                decoding="async"
                className="h-32 w-auto select-none rounded-xl border border-gold/25 object-cover shadow-[0_0_18px_rgba(0,0,0,.45)] sm:h-40"
              />
            </button>
          ))}
        </div>
      </div>
      {open !== null && <PhotoLightbox photos={photos} index={open} onIndex={setOpen} onClose={() => { setOpen(null); resumeLater() }} />}
    </>
  )
}
