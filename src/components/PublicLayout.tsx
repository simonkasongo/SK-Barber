import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useOutletContext } from 'react-router-dom'
import { MapPin, Phone } from 'lucide-react'
import { api } from '../lib/api'
import PricingMenu from './PricingMenu'
import skMark from '../assets/sk-mark.webp'
import { CLIENT_IDLE_MS, clientSession, useClientSession } from '../lib/clientSession'

/** « SK Barber » en or et blanc brillant (en-tête et pied de page) ; tout est en em : la taille suit celle du texte parent. */
function Brand() {
  return (
    <>
      {/* « SK » du logo : K formé d'un peigne et de ciseaux (scripts/make-sk-mark.mjs).
          Le S (76 % de l'image) a la même hauteur que le B de « Barber » ; aligné sur la ligne de base du texte. */}
      <img src={skMark} alt="" width={43} height={22} draggable={false} className="h-[.9375em] w-auto shrink-0 translate-y-[.03em] select-none drop-shadow-[0_0_5px_rgba(255,244,205,.35)]" />
      <span className="text-gold-shine">Barber</span>
    </>
  )
}

const FALLBACK = { address: '870 Rue St Jean-Bosco, Québec, QC G1V 2W7', phone: '367-380-1756' }

export const useFooter = () => useOutletContext<{ setFooterHidden: (v: boolean) => void }>()

/**
 * Fin de la session « Mes RDV » (§7.4) : en quittant la confirmation / « Mes RDV » (retour à l'accueil…),
 * en fermant l'onglet ou le navigateur, et après 10 min d'inactivité.
 */
function useClientSessionLifetime() {
  const { pathname } = useLocation()
  const { token } = useClientSession()
  useEffect(() => { if (pathname !== '/mes-rdv' && pathname !== '/reserver') clientSession.end() }, [pathname])
  useEffect(() => {
    const onHide = () => clientSession.end()
    window.addEventListener('pagehide', onHide)
    return () => window.removeEventListener('pagehide', onHide)
  }, [])
  useEffect(() => {
    if (!token) return
    let last = Date.now()
    const touch = () => { last = Date.now() }
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }))
    const i = setInterval(() => { if (Date.now() - last > CLIENT_IDLE_MS) clientSession.end('Vous avez été déconnecté après 10 minutes d’inactivité.') }, 15000)
    return () => { clearInterval(i); evs.forEach((e) => window.removeEventListener(e, touch)) }
  }, [token])
}

/** Mise en page de l'espace public : en-tête (nom du salon → accueil, Tarification), contenu, pied de page (adresse, téléphone).
 *  Sur l'accueil, en-tête et pied de page n'apparaissent qu'après le clic sur le logo (setFooterHidden). */
export default function PublicLayout() {
  useClientSessionLifetime()
  const [info, setInfo] = useState(FALLBACK)
  const [hidden, setHidden] = useState(false)
  useEffect(() => { api<typeof FALLBACK>('/public/info').then((i) => setInfo({ address: i.address || FALLBACK.address, phone: i.phone || FALLBACK.phone })).catch(() => {}) }, [])
  const m = info.address.match(/^(.*?)\s*(\(.*\))\s*$/)
  const [line1, line2] = m ? [m[1], m[2]] : [info.address, '']
  return (
    <div className="flex min-h-dvh flex-col">
      {!hidden && (
        <header className="fade-up relative z-20 flex shrink-0 items-center justify-between gap-3 border-b border-line/60 px-3 py-2 sm:px-5">
          <Link to="/" className="flex items-baseline gap-1.5 rounded-lg px-1 py-2 font-brand text-2xl font-bold leading-none text-gold transition hover:brightness-110" aria-label="SK Barber, retour à l'accueil">
            <Brand />
          </Link>
          <PricingMenu />
        </header>
      )}
      <Outlet context={{ setFooterHidden: setHidden }} />
      {!hidden && <footer className="relative z-10 border-t border-line/60 px-4 py-5 text-center text-sm text-neutral-300">
        <p className="mb-3 flex items-baseline justify-center gap-1.5 font-brand text-3xl font-bold" role="img" aria-label="SK Barber"><Brand /></p>
        {/* Adresse cliquable : ouvre Google Maps (application sur téléphone) */}
        <p className="flex justify-center">
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(info.address)}`} target="_blank" rel="noopener noreferrer"
            className="flex items-start gap-2 rounded-lg px-2 py-1 underline-offset-4 transition hover:text-gold hover:underline" aria-label={`Voir ${info.address} sur Google Maps`}>
            <MapPin size={16} className="mt-0.5 shrink-0 text-gold" />
            <span>{line1}{line2 && <><br />{line2}</>}</span>
          </a>
        </p>
        {/* Numéro cliquable : sur téléphone, ouvre l'application d'appel avec le numéro */}
        <p className="mt-1 flex items-center justify-center">
          <a href={`tel:+1${info.phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')}`} className="flex items-center gap-2 rounded-lg px-2 py-1 underline-offset-4 transition hover:text-gold hover:underline" aria-label={`Appeler le salon au ${info.phone}`}>
            <Phone size={16} className="text-gold" />{info.phone}
          </a>
        </p>
        <p className="mt-4 text-xs text-neutral-500">© {new Date().getFullYear()} SK Barber. Tous droits réservés.</p>
      </footer>}
    </div>
  )
}
