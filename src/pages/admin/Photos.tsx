// Photos du bandeau de la page d'accueil : ajout depuis le téléphone ou l'ordinateur, ordre, suppression.
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ImagePlus, Trash2, Upload } from 'lucide-react'
import { api } from '../../lib/api'
import { bundledPhotos, invalidatePhotos } from '../../lib/photos'
import { preparePhoto, toBase64 } from '../../lib/imageResize'

interface Item { id: number; thumb: string; large: string }

export default function Photos() {
  const [items, setItems] = useState<Item[] | null>(null)
  const [storage, setStorage] = useState<'blob' | 'local' | null>('blob')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(''); const [msg, setMsg] = useState('')
  const input = useRef<HTMLInputElement>(null)

  const load = () => api<{ items: Item[]; storage: 'blob' | 'local' | null }>('/admin/photos')
    .then((r) => { setItems(r.items); setStorage(r.storage) }).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])
  const changed = () => { invalidatePhotos(); localStorage.removeItem('skb-photos') }

  /** Envoie des photos une par une ; source : fichiers choisis ou photos d'origine du site */
  const upload = async (sources: { label: string; get: () => Promise<{ thumb: Blob; large: Blob }> }[]) => {
    setError(''); setMsg('')
    let done = 0
    try {
      for (const [i, s] of sources.entries()) {
        setBusy(`Envoi ${i + 1} / ${sources.length}…`)
        const { thumb, large } = await s.get().catch((e) => { throw new Error(`${s.label} : ${e.message}`) })
        await api('/admin/photos', { method: 'POST', body: { thumb: await toBase64(thumb), large: await toBase64(large) } })
          .catch((e) => { throw new Error(`${s.label} : ${e.message}`) })
        done++
      }
      setMsg(done === 1 ? 'Photo ajoutée.' : `${done} photos ajoutées.`)
    } catch (e: any) {
      setError(done ? `${done} photo(s) ajoutée(s), puis erreur — ${e.message}` : e.message)
    } finally {
      setBusy(''); changed(); load()
    }
  }

  const onFiles = (files: FileList | null) => {
    const list = [...(files ?? [])]
    if (input.current) input.current.value = ''
    if (list.length) upload(list.map((f) => ({ label: f.name, get: () => preparePhoto(f) })))
  }
  // Photos d'origine : déjà redimensionnées et sans métadonnées, envoyées telles quelles
  const importBundled = () => upload(bundledPhotos.map((p) => ({
    label: `Photo ${p.n}`,
    get: async () => {
      const [thumb, large] = await Promise.all([p.thumb, p.large].map((u) => fetch(u).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('fichier introuvable'))))))
      return { thumb, large }
    },
  })))

  const move = async (i: number, d: -1 | 1) => {
    if (!items) return
    const next = [...items]; [next[i], next[i + d]] = [next[i + d], next[i]]
    setItems(next); setError('')
    try { await api('/admin/photos/order', { method: 'PUT', body: { ids: next.map((x) => x.id) } }); changed() } catch (e: any) { setError(e.message); load() }
  }
  const remove = async (p: Item, i: number) => {
    if (!confirm(`Supprimer la photo n° ${i + 1} du bandeau de l'accueil ?`)) return
    setError(''); setMsg('')
    try { await api('/admin/photos/' + p.id, { method: 'DELETE' }); setMsg('Photo supprimée.'); changed(); load() } catch (e: any) { setError(e.message) }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl">Photos</h1>
        <button className="btn-gold btn-sm" disabled={!!busy || !storage} onClick={() => input.current?.click()}><ImagePlus size={16} /> Ajouter des photos</button>
        <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
      </div>
      <p className="text-sm text-neutral-400">
        Photos du bandeau défilant de la page d'accueil, dans l'ordre affiché ici. Elles sont redimensionnées automatiquement,
        et leur position GPS et autres informations sont retirées avant l'envoi.
      </p>
      {!storage && (
        <p role="alert" className="rounded-lg bg-amber-500/10 p-3 text-sm text-amber-200">
          Stockage non configuré : dans Vercel, ouvrez le projet → <b>Storage</b> → créez un <b>Blob</b> store en accès <b>Public</b>, reliez-le au projet, puis redéployez.
        </p>
      )}
      {busy && <p className="rounded-lg bg-gold/10 p-2 text-sm text-gold">{busy}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-500/10 p-2 text-sm text-red-300">{error}</p>}
      {msg && <p className="rounded-lg bg-emerald-500/10 p-2 text-sm text-emerald-300">{msg}</p>}

      {items === null ? <p className="text-neutral-400">Chargement…</p> : items.length === 0 ? (
        <div className="card space-y-3">
          <p className="text-sm text-neutral-300">
            Aucune photo ajoutée ici : le site affiche pour l'instant les <b>{bundledPhotos.length} photos d'origine</b>.
            Importez-les pour pouvoir les réordonner ou les supprimer, ou ajoutez vos propres photos (elles remplaceront alors les photos d'origine).
          </p>
          {bundledPhotos.length > 0 && (
            <button className="btn-ghost btn-sm" disabled={!!busy || !storage} onClick={importBundled}><Upload size={16} /> Importer les {bundledPhotos.length} photos d'origine</button>
          )}
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((p, i) => (
            <li key={p.id} className="card !p-2">
              <a href={p.large} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg bg-black">
                <img src={p.thumb} alt={`Photo ${i + 1}`} loading="lazy" className="aspect-[3/4] w-full object-cover" />
              </a>
              <div className="mt-2 flex items-center justify-between gap-1">
                <button className="btn-ghost btn-sm !px-2" disabled={i === 0 || !!busy} onClick={() => move(i, -1)} aria-label={`Avancer la photo ${i + 1}`}><ChevronLeft size={16} /></button>
                <span className="text-sm font-semibold text-gold">{i + 1}</span>
                <button className="btn-ghost btn-sm !px-2" disabled={i === items.length - 1 || !!busy} onClick={() => move(i, 1)} aria-label={`Reculer la photo ${i + 1}`}><ChevronRight size={16} /></button>
                <button className="btn-ghost btn-sm !px-2 text-red-300" disabled={!!busy} onClick={() => remove(p, i)} aria-label={`Supprimer la photo ${i + 1}`}><Trash2 size={16} /></button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
