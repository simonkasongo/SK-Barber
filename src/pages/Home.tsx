import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarCheck, CalendarSearch } from 'lucide-react'
import Logo from '../components/Logo'
import { useFooter } from '../components/PublicLayout'

export default function Home() {
  const [clicked, setClicked] = useState(false)
  const nav = useNavigate()
  const { setFooterHidden } = useFooter()
  // Le pied de page n'apparaît qu'après le clic sur le logo
  useEffect(() => { setFooterHidden(true); return () => setFooterHidden(false) }, [setFooterHidden])
  return (
    <main className="relative flex w-full flex-1 flex-col items-center justify-center overflow-hidden px-6 py-8 text-center">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(212,175,55,.12),transparent_60%)]" />
      <button
        onClick={() => { setClicked(true); setFooterHidden(false) }}
        aria-label="Découvrir SK Barber"
        className={`relative z-10 transition-all duration-700 ease-out ${clicked ? '-translate-y-6 scale-75' : 'scale-100'}`}
      >
        <span className={`absolute inset-0 ${clicked ? '' : 'pulse-ring'}`} />
        <Logo size={Math.min(360, typeof window !== 'undefined' ? window.innerWidth - 48 : 320)} className="logo-float relative" />
      </button>
      {clicked && (
        <div className="pop-in relative z-10 mt-2 flex w-full max-w-xs flex-col gap-3">
          <button onClick={() => nav('/reserver')} className="btn-gold px-10 py-4 text-lg shadow-[0_0_40px_rgba(212,175,55,.3)]">
            <CalendarCheck size={22} /> Prendre RDV
          </button>
          <button onClick={() => nav('/mes-rdv')} className="btn-ghost px-10 py-3.5 text-base">
            <CalendarSearch size={20} /> Mes RDV
          </button>
        </div>
      )}
    </main>
  )
}
