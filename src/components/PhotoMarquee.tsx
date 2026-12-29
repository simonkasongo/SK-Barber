// Bandeau de photos qui défile en continu (page d'accueil), animé image par image.
// • Glisser le doigt : le bandeau suit le doigt (vitesse et sens), garde l'élan au relâchement,
//   puis revient en douceur à la vitesse normale.
// • La photo la plus proche du milieu de l'écran est légèrement agrandie.
// • Toucher une photo sans glisser : agrandissement avec flèches (PhotoLightbox).
import { useEffect, useRef, useState } from 'react'
import { usePhotos } from '../lib/photos'
import PhotoLightbox from './PhotoLightbox'

const BASE_SPEED = 30 // px/s : vitesse de défilement normale
const RETURN_TAU = 0.9 // s : temps caractéristique du retour à la vitesse normale après un lancer
const MAX_SPEED = 3500 // px/s : élan maximal après un lancer
const SWIPE_PX = 8 // au-delà, c'est un glissement et non un toucher
const ZOOM = 0.37 // agrandissement de la photo du milieu : ×1,37 (= 1,14 × 1,2)
const COPIES = 3 // la liste est répétée pour boucler sans vide, même sur un grand écran

interface Drag { x0: number; y0: number; lastX: number; lastT: number; vel: number; index: number | null }

export default function PhotoMarquee({ className = '' }: { className?: string }) {
  const [open, setOpen] = useState<number | null>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const items = useRef<(HTMLButtonElement | null)[]>([])
  const s = useRef({ offset: 0, v: BASE_SPEED, drag: null as Drag | null, moved: false, tap: null as number | null, paused: false, period: 0, layout: [] as { left: number; w: number }[] })
  const photos = usePhotos()
  const n = photos.length

  useEffect(() => { s.current.paused = open !== null }, [open])

  useEffect(() => {
    if (!n || !track.current || !wrap.current) return
    const st = s.current
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // Positions des photos dans la bande (recalculées si la taille change, ex. images chargées, rotation)
    const measure = () => {
      const els = items.current
      if (!els[0] || !els[n]) return
      st.period = els[n]!.offsetLeft - els[0]!.offsetLeft
      st.layout = els.map((e) => ({ left: e?.offsetLeft ?? 0, w: e?.offsetWidth ?? 0 }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(track.current); ro.observe(wrap.current)

    let raf = 0, last = performance.now()
    const frame = (t: number) => {
      if (!track.current || !wrap.current) return // page quittée : le bandeau n'existe plus
      const dt = Math.min(0.05, (t - last) / 1000); last = t
      if (!st.drag && !st.paused) {
        // Retour exponentiel (fluide) vers la vitesse normale, puis avancée
        const target = reduce ? 0 : BASE_SPEED
        st.v += (target - st.v) * (1 - Math.exp(-dt / RETURN_TAU))
        st.offset += st.v * dt
      }
      if (st.period > 0) st.offset = ((st.offset % st.period) + st.period) % st.period
      track.current.style.transform = `translate3d(${-st.offset}px,0,0)`
      // Agrandissement selon la distance au milieu de l'écran (courbe en cloche)
      const cx = wrap.current.clientWidth / 2
      st.layout.forEach((l, i) => {
        const el = items.current[i]
        if (!el || !l.w) return
        const d = (l.left + l.w / 2 - st.offset - cx) / (l.w * 0.85)
        const k = Math.exp(-d * d)
        el.style.transform = `scale(${(1 + ZOOM * k).toFixed(4)})`
        el.style.zIndex = k > 0.5 ? '2' : '1'
      })
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [photos])

  if (!n) return null

  const indexAt = (target: EventTarget | null) => {
    const b = (target as HTMLElement | null)?.closest?.('[data-i]')
    return b ? Number(b.getAttribute('data-i')) % n : null
  }
  const onDown = (e: React.PointerEvent) => {
    const st = s.current
    st.drag = { x0: e.clientX, y0: e.clientY, lastX: e.clientX, lastT: performance.now(), vel: 0, index: indexAt(e.target) }
    st.moved = false; st.tap = null
    st.v = 0 // le doigt posé arrête le bandeau
    wrap.current?.setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent) => {
    const st = s.current, d = st.drag
    if (!d) return
    const now = performance.now(), dx = e.clientX - d.lastX, dt = (now - d.lastT) / 1000
    st.offset -= dx // le bandeau suit le doigt
    if (dt > 0) d.vel = d.vel * 0.25 + (-dx / dt) * 0.75 // vitesse du doigt, lissée
    d.lastX = e.clientX; d.lastT = now
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > SWIPE_PX) st.moved = true
  }
  const onUp = () => {
    const st = s.current, d = st.drag
    if (!d) return
    st.drag = null
    if (st.moved) {
      // Élan du doigt au relâchement (nul si le doigt s'était arrêté avant d'être levé)
      const fresh = performance.now() - d.lastT < 80
      st.v = fresh ? Math.max(-MAX_SPEED, Math.min(MAX_SPEED, d.vel)) : 0
    } else st.tap = d.index // ouvert au « click » qui suit (sinon ce click fermerait aussitôt l'agrandissement)
  }
  const onClick = () => { const st = s.current; if (st.tap !== null) { setOpen(st.tap); st.tap = null } }
  const onCancel = () => { s.current.drag = null } // défilement vertical de la page : le bandeau reprend en douceur

  return (
    <>
      <div
        ref={wrap}
        className={`marquee w-full cursor-grab overflow-hidden py-7 select-none sm:py-9 [touch-action:pan-y] active:cursor-grabbing ${className}`}
        aria-label="Photos du salon SK Barber"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onClick={onClick}
      >
        <div ref={track} className="relative flex w-max gap-3 will-change-transform">
          {Array.from({ length: n * COPIES }, (_, i) => photos[i % n]).map((p, i) => (
            <button
              key={i}
              ref={(el) => { items.current[i] = el }}
              data-i={i}
              type="button"
              tabIndex={i < n ? 0 : -1}
              aria-hidden={i >= n || undefined}
              aria-label={`Agrandir la photo ${(i % n) + 1}`}
              // Toucher / clic souris : géré par le bandeau (onClick) ; ici seulement le clavier (Entrée, Espace)
              onClick={(e) => { if (e.detail === 0) setOpen(i % n) }}
              className="relative shrink-0 cursor-zoom-in rounded-xl focus-visible:outline-2 focus-visible:outline-gold"
            >
              <img
                src={p.thumb}
                alt=""
                draggable={false}
                loading={i < 6 ? 'eager' : 'lazy'}
                decoding="async"
                className="pointer-events-none h-32 w-auto rounded-xl border border-gold/25 object-cover shadow-[0_0_18px_rgba(0,0,0,.45)] sm:h-40"
              />
            </button>
          ))}
        </div>
      </div>
      {open !== null && <PhotoLightbox photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />}
    </>
  )
}
