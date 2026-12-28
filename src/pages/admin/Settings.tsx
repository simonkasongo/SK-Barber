import { useEffect, useState } from 'react'
import { api } from '../../lib/api'

export default function Settings() {
  const [s, setS] = useState({ cancelLimitMinutes: 60, address: '', phone: '', ntfyTopic: '' })
  const [cur, setCur] = useState(''); const [nw, setNw] = useState('')
  const [msg, setMsg] = useState(''); const [error, setError] = useState('')
  useEffect(() => { api<typeof s>('/admin/settings').then(setS) }, [])
  const run = async (fn: () => Promise<unknown>, ok: string) => { setMsg(''); setError(''); try { await fn(); setMsg(ok) } catch (e: any) { setError(e.message) } }
  return (
    <div className="max-w-xl space-y-6">
      <h1 className="font-display text-2xl">Paramètres</h1>
      {error && <p role="alert" className="rounded-lg bg-red-500/10 p-2 text-sm text-red-300">{error}</p>}
      {msg && <p className="rounded-lg bg-emerald-500/10 p-2 text-sm text-emerald-300">{msg}</p>}
      <section className="card space-y-3">
        <h2 className="font-semibold">Salon et politique d'annulation</h2>
        <div><label className="label">Annulation client possible jusqu'à (minutes avant le RDV)</label><input type="number" min={0} step={5} className="input" value={s.cancelLimitMinutes} onChange={(e) => setS({ ...s, cancelLimitMinutes: Number(e.target.value) })} /></div>
        <div><label className="label">Adresse</label><input className="input" value={s.address} onChange={(e) => setS({ ...s, address: e.target.value })} /></div>
        <div><label className="label">Téléphone</label><input className="input" value={s.phone} onChange={(e) => setS({ ...s, phone: e.target.value })} /></div>
        <button className="btn-gold" onClick={() => run(() => api('/admin/settings', { method: 'PUT', body: s }), 'Paramètres enregistrés.')}>Enregistrer</button>
      </section>
      <section className="card space-y-3">
        <h2 className="font-semibold">Notifications sur le téléphone (ntfy)</h2>
        <p className="text-sm text-neutral-400">Installez l'application gratuite <b>ntfy</b> (App Store / Google Play), touchez « + » et abonnez-vous au sujet ci-dessous. Vous serez prévenu de chaque nouveau RDV, modification ou annulation par un client. Gardez ce sujet secret : quiconque le connaît peut lire ces notifications. Laissez vide pour désactiver.</p>
        <div><label className="label">Sujet ntfy</label><input className="input font-mono" autoComplete="off" spellCheck={false} value={s.ntfyTopic} onChange={(e) => setS({ ...s, ntfyTopic: e.target.value })} /></div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-gold" onClick={() => run(() => api('/admin/settings', { method: 'PUT', body: s }), 'Paramètres enregistrés.')}>Enregistrer</button>
          <button className="btn-ghost" onClick={() => run(() => api('/admin/settings/ntfy-test', { method: 'POST', body: { ntfyTopic: s.ntfyTopic } }), 'Notification de test envoyée : vérifiez votre téléphone.')}>Envoyer un test</button>
        </div>
      </section>
      <section className="card space-y-3">
        <h2 className="font-semibold">Changer le mot de passe</h2>
        <input type="password" autoComplete="current-password" placeholder="Mot de passe actuel" className="input" value={cur} onChange={(e) => setCur(e.target.value)} />
        <input type="password" autoComplete="new-password" placeholder="Nouveau mot de passe (10 caractères min.)" className="input" value={nw} onChange={(e) => setNw(e.target.value)} />
        <button className="btn-gold" onClick={() => run(async () => { await api('/admin/password', { method: 'POST', body: { current: cur, next: nw } }); setCur(''); setNw('') }, 'Mot de passe modifié.')}>Modifier</button>
      </section>
    </div>
  )
}
