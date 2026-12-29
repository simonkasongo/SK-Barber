import { useEffect, useState } from 'react'
import { Plus } from 'lucide-react'
import { api, Service } from '../../lib/api'

export default function Services() {
  const [list, setList] = useState<Service[]>([])
  const [error, setError] = useState(''); const [msg, setMsg] = useState('')
  const load = () => api<Service[]>('/admin/services').then(setList).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])
  const upd = (id: number, p: Partial<Service>) => setList(list.map((s) => (s.id === id ? { ...s, ...p } : s)))
  const save = async (s: Service) => { setError(''); setMsg(''); try { await api('/admin/services/' + s.id, { method: 'PATCH', body: s }); setMsg(`« ${s.name} » enregistrée.`); load() } catch (e: any) { setError(e.message) } }
  const add = async () => { try { await api('/admin/services', { method: 'POST', body: { name: 'Nouvelle prestation', price: 0, duration: 60 } }); load() } catch (e: any) { setError(e.message) } }
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="font-display text-2xl">Prestations</h1><button className="btn-gold btn-sm" onClick={add}><Plus size={16} /> Ajouter</button></div>
      {error && <p role="alert" className="rounded-lg bg-red-500/10 p-2 text-sm text-red-300">{error}</p>}
      {msg && <p className="rounded-lg bg-emerald-500/10 p-2 text-sm text-emerald-300">{msg}</p>}
      <p className="text-sm text-neutral-400">Les prestations ne sont jamais supprimées (historique conservé) : désactivez-les pour les masquer aux clients. Le tarif d'une réservation existante ne change pas.</p>
      {list.map((s) => (
        <div key={s.id} className={`card grid gap-3 sm:grid-cols-[1fr_7rem_7rem_auto_auto] sm:items-end ${s.isActive ? '' : 'opacity-60'}`}>
          <div><label className="label">Nom</label><input className="input !py-2" value={s.name} onChange={(e) => upd(s.id, { name: e.target.value })} /></div>
          <div><label className="label">Tarif (CAD)</label><input type="number" min={0} step="0.5" className="input !py-2" value={s.price} onChange={(e) => upd(s.id, { price: Number(e.target.value) })} /></div>
          <div><label className="label">Durée (min)</label><input type="number" min={15} step={15} className="input !py-2" value={s.duration} onChange={(e) => upd(s.id, { duration: Number(e.target.value) })} /></div>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={!!s.isActive} onChange={(e) => upd(s.id, { isActive: e.target.checked })} />Active</label>
          <button className="btn-gold btn-sm" onClick={() => save(s)}>Enregistrer</button>
        </div>
      ))}
    </div>
  )
}
