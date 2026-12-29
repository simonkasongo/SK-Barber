// Menu « Tarification » : bouton ☰ (placé dans l'en-tête de l'accueil), panneau latéral droit avec les tarifs (fermeture : croix, clic à côté, Échap).
// Les tarifs viennent de la base (Admin → Prestations) : toujours à jour.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { CalendarCheck, Menu, Scissors, X } from 'lucide-react'
import { api } from '../lib/api'
import { fmtPrice } from '../lib/format'

interface Service { id: number; name: string; price: number; duration: number }

export default function PricingMenu() {
  const [open, setOpen] = useState(false)
  const [services, setServices] = useState<Service[] | null>(null)
  const [error, setError] = useState(false)
  const nav = useNavigate()

  useEffect(() => {
    if (!open) return
    if (!services) api<Service[]>('/public/services').then(setServices).catch(() => setError(true))
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    const o = document.body.style.overflow; document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = o }
  }, [open, services])

  return (
    <>
      <button
        type="button"
        onClick={() => { setError(false); setOpen(true) }}
        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-neutral-200 transition hover:bg-white/5 active:scale-95"
        aria-label="Ouvrir la tarification"
        aria-expanded={open}
      >
        <Menu size={22} className="text-gold" /> Tarification
      </button>
      {createPortal(
        <div className={`fixed inset-0 z-50 ${open ? '' : 'pointer-events-none'}`} aria-hidden={!open}>
          <div className={`absolute inset-0 bg-black/70 transition-opacity duration-300 ${open ? 'opacity-100' : 'opacity-0'}`} onClick={() => setOpen(false)} />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Tarification"
            className={`absolute inset-y-0 right-0 flex w-[85vw] max-w-sm flex-col border-l border-line bg-ink shadow-[0_0_40px_rgba(0,0,0,.6)] transition-transform duration-300 ease-out ${open ? 'translate-x-0' : 'translate-x-full'}`}
          >
            <button type="button" onClick={() => setOpen(false)} className="absolute right-3 top-3 rounded-lg p-2 text-neutral-300 transition hover:bg-white/5 hover:text-white" aria-label="Fermer la tarification" tabIndex={open ? 0 : -1}>
              <X size={22} />
            </button>
            <div className="border-b border-line/60 px-5 pb-4 pt-5">
              <h2 className="font-display text-2xl font-bold text-gold">Tarification</h2>
              <p className="mt-1 text-sm text-neutral-300">Payable comptant ou via Interac e-Transfer</p>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {error ? <p className="text-sm text-red-300">Impossible de charger les tarifs. Réessayez dans un instant.</p>
                : !services ? <p className="text-sm text-neutral-400">Chargement…</p>
                : services.length === 0 ? <p className="text-sm text-neutral-400">Aucune prestation pour le moment.</p>
                : (
                  <ul className="space-y-3">
                    {services.map((s) => (
                      <li key={s.id} className="flex w-full items-center justify-between gap-3 rounded-2xl border border-line bg-panel p-5 text-left">
                        <span className="flex min-w-0 items-center gap-3"><Scissors className="shrink-0 text-gold" size={20} /><span className="font-semibold">{s.name}</span></span>
                        <span className="shrink-0 text-lg font-bold text-gold">{fmtPrice(s.price)}</span>
                      </li>
                    ))}
                  </ul>
                )}
            </div>
            <div className="border-t border-line/60 p-5">
              <button type="button" className="btn-gold w-full" tabIndex={open ? 0 : -1} onClick={() => { setOpen(false); nav('/reserver') }}><CalendarCheck size={18} /> Prendre RDV</button>
            </div>
          </aside>
        </div>,
        document.body,
      )}
    </>
  )
}
