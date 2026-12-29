import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarCheck, CalendarSearch } from 'lucide-react'
import Logo from '../components/Logo'
import PhotoMarquee from '../components/PhotoMarquee'
import PricingMenu from '../components/PricingMenu'
import { useFooter } from '../components/PublicLayout'

const CLICKED_SCALE = 0.7 // taille du logo une fois les boutons affichés

export default function Home() {
  const [clicked, setClicked] = useState(false)
  const nav = useNavigate()
  const { setFooterHidden } = useFooter()
  // Le pied de page n'apparaît qu'après le clic sur le logo
  useEffect(() => { setFooterHidden(true); return () => setFooterHidden(false) }, [setFooterHidden])
  const size = Math.min(300, typeof window !== 'undefined' ? window.innerWidth - 64 : 280)
  return (
    <>
    {/* En-tête (après le clic sur le logo) : menu Tarification, séparé du contenu par un trait comme le pied de page */}
    {clicked && (
      <header className="fade-up relative z-20 flex shrink-0 justify-end border-b border-line/60 px-3 py-2 sm:px-5">
        <PricingMenu />
      </header>
    )}
    <main className="relative flex w-full flex-1 flex-col items-center justify-center overflow-hidden px-6 py-6 text-center">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(212,175,55,.12),transparent_60%)]" />
      <button
        onClick={() => { setClicked(true); setFooterHidden(false) }}
        aria-label="Découvrir SK Barber"
        // Réduit depuis le haut, et la marge négative récupère la place libérée : boutons et photos remontent.
        style={{ transform: `scale(${clicked ? CLICKED_SCALE : 1})`, marginBottom: clicked ? -size * (1 - CLICKED_SCALE) : 0 }}
        className="relative z-10 origin-top transition-all duration-700 ease-out"
      >
        <span className={`absolute inset-0 ${clicked ? '' : 'pulse-ring'}`} />
        <Logo size={size} className="logo-float relative" />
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
          <PhotoMarquee className="fade-up relative z-10 -mx-6 mt-3 w-[calc(100%+3rem)] [animation-delay:.25s]" />
        </>
      )}
    </main>
    </>
  )
}
