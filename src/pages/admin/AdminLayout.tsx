import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { BarChart3, Bell, CalendarClock, CalendarDays, Images, LayoutDashboard, LogOut, Scissors, Settings as Cog, Users } from 'lucide-react'
import { api } from '../../lib/api'

const links = [
  { to: '/admin', label: 'Tableau de bord', icon: LayoutDashboard, end: true },
  { to: '/admin/rendez-vous', label: 'Rendez-vous', icon: CalendarDays },
  { to: '/admin/clients', label: 'Clients', icon: Users },
  { to: '/admin/disponibilites', label: 'Disponibilités', icon: CalendarClock },
  { to: '/admin/prestations', label: 'Prestations', icon: Scissors },
  { to: '/admin/photos', label: 'Photos', icon: Images },
  { to: '/admin/statistiques', label: 'Statistiques', icon: BarChart3 },
  { to: '/admin/parametres', label: 'Paramètres', icon: Cog },
]

interface Notif { id: number; message: string; is_read: number; created_at: string }

export default function AdminLayout() {
  const nav = useNavigate()
  const [ok, setOk] = useState(false)
  const [notifs, setNotifs] = useState<{ items: Notif[]; unread: number }>({ items: [], unread: 0 })
  const [open, setOpen] = useState(false)

  const loadNotifs = () => api('/admin/notifications').then(setNotifs).catch(() => {})

  useEffect(() => {
    api('/admin/me').then(() => setOk(true)).catch(() => nav('/admin/login', { replace: true }))
  }, [nav])

  // Nouvelles notifications : vérification toutes les 15 s (l'hébergement serverless ne garde pas de connexion ouverte)
  // + notification navigateur pour chaque nouvel événement client.
  useEffect(() => {
    if (!ok) return
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission()
    let lastId: number | null = null
    let stopped = false
    const poll = async () => {
      const n = await api<{ items: Notif[]; unread: number }>('/admin/notifications').catch(() => null)
      if (!n || stopped) return
      setNotifs(n)
      const fresh = lastId === null ? [] : n.items.filter((x) => x.id > lastId!)
      lastId = n.items[0]?.id ?? lastId ?? 0
      if (fresh.length) {
        window.dispatchEvent(new Event('skb-refresh'))
        if ('Notification' in window && Notification.permission === 'granted') {
          for (const x of fresh.slice(0, 3)) new Notification('SK Barber', { body: x.message, icon: '/favicon.svg' })
        }
      }
    }
    poll()
    const timer = setInterval(() => { if (document.visibilityState === 'visible') poll() }, 15000)
    const onVisible = () => { if (document.visibilityState === 'visible') poll() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { stopped = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [ok])

  if (!ok) return <div className="p-8 text-neutral-400">Chargement…</div>
  const logout = async () => { await api('/admin/logout', { method: 'POST', body: {} }); nav('/admin/login') }

  return (
    <div className="min-h-dvh md:flex">
      <aside className="hidden w-60 shrink-0 border-r border-line bg-panel p-4 md:block">
        <div className="mb-6 font-display text-xl text-gold">SK Barber</div>
        <nav className="space-y-1">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 ${isActive ? 'bg-gold/15 text-gold' : 'text-neutral-300 hover:bg-white/5'}`}><l.icon size={18} />{l.label}</NavLink>
          ))}
        </nav>
      </aside>
      <div className="min-w-0 flex-1 pb-20 md:pb-0">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-ink/90 px-4 py-3 backdrop-blur">
          <span className="font-display text-gold md:hidden">SK Barber</span><span className="hidden md:block" />
          <div className="relative flex items-center gap-2">
            <button className="btn-ghost btn-sm relative" aria-label="Notifications" onClick={() => { setOpen(!open); if (!open) api('/admin/notifications/read', { method: 'POST', body: {} }).then(loadNotifs) }}>
              <Bell size={18} />{notifs.unread > 0 && <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-gold text-xs font-bold text-ink">{notifs.unread}</span>}
            </button>
            <button className="btn-ghost btn-sm" onClick={logout} aria-label="Déconnexion"><LogOut size={18} /></button>
            {open && (
              <div className="absolute right-0 top-11 z-30 max-h-96 w-80 overflow-auto rounded-xl border border-line bg-panel p-2 shadow-xl">
                {notifs.items.length === 0 ? <p className="p-3 text-sm text-neutral-400">Aucune notification.</p> : notifs.items.map((n) => (
                  <div key={n.id} className={`rounded-lg p-2 text-sm ${n.is_read ? 'text-neutral-400' : 'bg-gold/10'}`}>{n.message}<div className="text-xs text-neutral-500">{n.created_at}</div></div>
                ))}
              </div>
            )}
          </div>
        </header>
        <div className="p-4 md:p-6"><Outlet /></div>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-line bg-panel py-1 md:hidden">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} aria-label={l.label} className={({ isActive }) => `rounded-lg p-3 ${isActive ? 'text-gold' : 'text-neutral-400'}`}><l.icon size={20} /></NavLink>
        ))}
      </nav>
    </div>
  )
}
