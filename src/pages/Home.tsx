import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarCheck, CalendarSearch } from 'lucide-react'
import Logo from '../components/Logo'
import PhotoMarquee from '../components/PhotoMarquee'
import { useFooter } from '../components/PublicLayout'

const CLICKED_SCALE = 0.7 // taille du logo une fois les boutons affichés

// Le logo flottant n'apparaît qu'à l'ouverture du site ou au rechargement de l'accueil : faux si le site a été ouvert sur une autre page (une adresse inconnue affiche l'accueil).
// Tout retour à l'accueil depuis une autre page du site affiche directement les boutons et les photos.
let introPending = !/^\/(reserver|mes-rdv|admin)(\/|$)/i.test(window.location.pathname)

export default function Home() {
  const [clicked, setClicked] = useState(() => !introPending)
  useEffect(() => { introPending = false }, [])
  const nav = useNavigate()
  const { setFooterHidden } = useFooter()
  // En-tête et pied de page n'apparaissent qu'une fois les boutons affichés
  useEffect(() => { setFooterHidden(!clicked); return () => setFooterHidden(false) }, [clicked, setFooterHidden])
  const size = Math.min(300, typeof window !== 'undefined' ? window.innerWidth - 64 : 280)
  return (
    <main className={`relative flex w-full flex-1 flex-col items-center justify-center overflow-hidden px-6 pt-6 text-center ${clicked ? "before:grow before:content-['']" : 'pb-6'}`}>
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(212,175,55,.12),transparent_60%)]" />
      <button
        onClick={() => setClicked(true)}
        aria-label="Découvrir SK Barber"
        // Réduit depuis le haut, et la marge négative récupère la place libérée : boutons et photos remontent.
        style={{ transform: `scale(${clicked ? CLICKED_SCALE : 1})`, marginBottom: clicked ? -size * (1 - CLICKED_SCALE) : 0 }}
        className="relative z-10 origin-top transition-all duration-700 ease-out"
      >
        <span className={`absolute inset-0 ${clicked ? 'logo-wave' : 'pulse-ring'}`} />
        <Logo size={size} className={`logo-float relative ${clicked ? 'logo-blur-loop' : ''}`} />
      </button>
      {clicked && (
        <>
          <div className="pop-in relative z-10 mt-3 flex w-full max-w-[17rem] flex-col gap-2.5">
            <button onClick={() => nav('/reserver')} className="btn-gold px-8 py-3.5 text-base shadow-[0_0_34px_rgba(212,175,55,.3)]">
              <CalendarCheck size={20} /> Prendre RDV
            </button>
            <button onClick={() => nav('/mes-rdv')} className="btn-ghost px-8 py-3 text-sm">
              <CalendarSearch size={18} /> Mes RDV
            </button>
          </div>
          {/* Bandeau centré entre « Mes RDV » et la ligne du pied de page ; l'espace libre restant va au-dessus du logo (before:grow) */}
          <div className="relative z-10 -mx-6 flex w-[calc(100%+3rem)] grow flex-col justify-center py-3">
            <PhotoMarquee className="fade-up [animation-delay:.25s]" />
          </div>
        </>
      )}
    </main>
  )
}
