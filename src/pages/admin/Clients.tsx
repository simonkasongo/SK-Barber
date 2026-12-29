import { useEffect, useState } from 'react'
import { Archive, ArchiveRestore, Ban, Pencil, Search, ShieldCheck, Trash2 } from 'lucide-react'
import Modal from '../../components/Modal'
import { api, Appt } from '../../lib/api'
import { fmtDate, fmtPrice, fmtTime, STATUS } from '../../lib/format'

interface C { id: number; firstName: string; phone: string; isBlocked: boolean; createdAt: string; appointments: number }
interface Detail { id: number; firstName: string; phone: string; isBlocked: boolean; archivedAt: string | null; history: Appt[] }
const BlockedBadge = () => <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 align-middle text-xs font-normal text-red-300"><Ban size={12} /> Bloqué</span>

export default function Clients() {
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<C[]>([])
  const [sel, setSel] = useState<Detail | null>(null)
  const [editing, setEditing] = useState(false)
  const [fn, setFn] = useState(''); const [ph, setPh] = useState('')
  const [error, setError] = useState('')
  const [archives, setArchives] = useState(false)

  const load = () => api<C[]>(`/admin/clients?q=${encodeURIComponent(q)}${archives ? '&archived=1' : ''}`).then(setRows).catch((e) => setError(e.message))
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t) }, [q, archives])
  const open = (id: number) => api<Detail>('/admin/clients/' + id).then((d) => { setSel(d); setFn(d.firstName); setPh(d.phone); setEditing(false); setError('') })
  const save = async () => { try { await api('/admin/clients/' + sel!.id, { method: 'PATCH', body: { firstName: fn, phone: ph } }); await open(sel!.id); load() } catch (e: any) { setError(e.message) } }
  const toggleBlock = async () => {
    const blocked = !sel!.isBlocked
    if (blocked && !confirm(`Bloquer ${sel!.firstName} ? Les réservations et modifications en ligne seront refusées pour son numéro (${sel!.phone}). Ses RDV existants sont conservés.`)) return
    try { await api(`/admin/clients/${sel!.id}/block`, { method: 'POST', body: { blocked } }); await open(sel!.id); load() } catch (e: any) { setError(e.message) }
  }
  const del = async () => {
    if (!confirm(`Supprimer ${sel!.firstName} ? Le client disparaît de la liste ; son historique de réservations est conservé dans les archives.`)) return
    try { await api('/admin/clients/' + sel!.id, { method: 'DELETE' }); setSel(null); load() } catch (e: any) { setError(e.message) }
  }
  const restore = async () => {
    try { await api(`/admin/clients/${sel!.id}/restore`, { method: 'POST', body: {} }); setSel(null); load() } catch (e: any) { setError(e.message) }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl">Clients</h1>
        <div className="flex overflow-hidden rounded-lg border border-line text-sm">
          <button className={`px-3 py-1.5 ${!archives ? 'bg-gold text-ink' : ''}`} onClick={() => setArchives(false)}>Actifs</button>
          <button className={`flex items-center gap-1 px-3 py-1.5 ${archives ? 'bg-gold text-ink' : ''}`} onClick={() => setArchives(true)}><Archive size={14} /> Archives</button>
        </div>
      </div>
      <div className="relative"><Search size={16} className="absolute left-3 top-3.5 text-neutral-500" /><input className="input !pl-9" placeholder="Rechercher par prénom ou téléphone" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {error && !sel && <p className="text-red-300">{error}</p>}
      <div className="space-y-2">
        {rows.length === 0 && <p className="card text-neutral-400">{archives ? 'Aucun client archivé.' : 'Aucun client.'}</p>}
        {rows.map((c) => (
          <button key={c.id} onClick={() => open(c.id)} className="card flex w-full items-center justify-between !p-4 text-left hover:border-gold/50">
            <span><b>{c.firstName}</b>{c.isBlocked && <BlockedBadge />}<span className="block text-sm text-neutral-400">{c.phone}</span></span>
            <span className="text-sm text-neutral-400">{c.appointments} RDV</span>
          </button>
        ))}
      </div>
      {sel && (
        <Modal title={sel.firstName} onClose={() => setSel(null)}>
          {error && <p role="alert" className="mb-2 rounded-lg bg-red-500/10 p-2 text-sm text-red-300">{error}</p>}
          {editing ? (
            <div className="space-y-3">
              <div><label className="label">Prénom</label><input className="input" value={fn} onChange={(e) => setFn(e.target.value)} /></div>
              <div><label className="label">Téléphone</label><input className="input" value={ph} onChange={(e) => setPh(e.target.value)} /></div>
              <button className="btn-gold w-full" onClick={save}>Enregistrer</button>
            </div>
          ) : (
            <>
              <p className="text-neutral-300">{sel.phone}{sel.isBlocked && <BlockedBadge />}</p>
              {sel.archivedAt ? (
                <div className="my-3 space-y-2">
                  <p className="rounded-lg bg-white/5 p-2 text-sm text-neutral-400">Client supprimé le {sel.archivedAt.slice(0, 10)} — historique conservé en archive. S'il réserve de nouveau, il redevient actif automatiquement.</p>
                  <button className="btn-ghost btn-sm text-emerald-300" onClick={restore}><ArchiveRestore size={14} /> Restaurer</button>
                </div>
              ) : (
                <div className="my-3 flex flex-wrap gap-2">
                  <button className="btn-ghost btn-sm" onClick={() => setEditing(true)}><Pencil size={14} /> Modifier</button>
                  <button className={`btn-ghost btn-sm ${sel.isBlocked ? 'text-emerald-300' : 'text-amber-300'}`} onClick={toggleBlock}>{sel.isBlocked ? <><ShieldCheck size={14} /> Débloquer</> : <><Ban size={14} /> Bloquer</>}</button>
                  <button className="btn-ghost btn-sm text-red-300" onClick={del}><Trash2 size={14} /> Supprimer</button>
                </div>
              )}
              <h3 className="mb-2 font-semibold">Historique</h3>
              <ul className="space-y-2 text-sm">
                {sel.history.map((a) => (
                  <li key={a.id} className="rounded-lg bg-white/5 p-2"><div className="flex justify-between"><span>{fmtDate(a.date)} · {fmtTime(a.startTime)}</span><span className={`rounded-full px-2 text-xs ${STATUS[a.status].cls}`}>{STATUS[a.status].label}</span></div><div className="text-neutral-400">{a.service} · {fmtPrice(a.price)}</div></li>
                ))}
              </ul>
            </>
          )}
        </Modal>
      )}
    </div>
  )
}
