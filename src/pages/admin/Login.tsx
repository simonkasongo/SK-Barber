import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../lib/api'
import Logo from '../../components/Logo'

export default function Login() {
  const nav = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [forgot, setForgot] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try { await api('/admin/login', { method: 'POST', body: { email, password } }); nav('/admin') }
    catch (err: any) { setError(err.message) } finally { setBusy(false) }
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4">
      <Logo size={140} className="mx-auto mb-4" animated={false} />
      <form onSubmit={submit} className="card space-y-4">
        <h1 className="text-center font-display text-xl">Espace administrateur</h1>
        {error && <p role="alert" className="rounded-lg bg-red-500/10 p-2 text-sm text-red-300">{error}</p>}
        <div><label className="label" htmlFor="e">Courriel</label><input id="e" type="email" autoComplete="username" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <div><label className="label" htmlFor="p">Mot de passe</label><input id="p" type="password" autoComplete="current-password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        <button className="btn-gold w-full" disabled={busy}>Se connecter</button>
        <button type="button" className="w-full text-center text-sm text-neutral-400 underline" onClick={() => setForgot(!forgot)}>Mot de passe oublié ?</button>
        {forgot && <p className="rounded-lg bg-white/5 p-3 text-sm text-neutral-300">La réinitialisation se fait de façon sécurisée sur le serveur : exécutez <code className="text-gold">npm run admin:setup -- votre@courriel</code> dans le dossier <code>Code</code>, puis saisissez un nouveau mot de passe.</p>}
      </form>
      <Link to="/" className="mt-4 text-center text-sm text-neutral-500">← Retour au site</Link>
    </main>
  )
}
