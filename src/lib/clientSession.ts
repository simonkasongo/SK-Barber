// Session de l'espace « Mes RDV », partagée entre l'écran de confirmation de réservation et la page « Mes RDV ».
// Le jeton reste en mémoire uniquement : il disparaît au retour à l'accueil, à la fermeture de l'onglet
// et après 10 min d'inactivité (le serveur applique la même règle).
import { useSyncExternalStore } from 'react'
import { api } from './api'

export const CLIENT_IDLE_MS = 10 * 60 * 1000

interface State { token: string | null; firstName: string; notice: string; editRef: string | null }
let state: State = { token: null, firstName: '', notice: '', editRef: null }
const subs = new Set<() => void>()
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; subs.forEach((f) => f()) }

export const clientSession = {
  get: () => state,
  start(token: string, firstName: string) { if (state.token && state.token !== token) this.end(); set({ token, firstName, notice: '' }) },
  /** Ferme la session (côté serveur aussi) ; message facultatif affiché sur « Mes RDV ». */
  end(notice = '') {
    const t = state.token
    set({ token: null, firstName: '', notice, editRef: null })
    if (t) api('/public/client/logout', { method: 'POST', body: {}, token: t, keepalive: true }).catch(() => {})
  },
  clearNotice() { if (state.notice) set({ notice: '' }) },
  /** RDV à ouvrir directement en modification à l'arrivée sur « Mes RDV ». */
  setEditRef(ref: string | null) { set({ editRef: ref }) },
  /** Appel authentifié ; une session expirée côté serveur la ferme ici aussi. */
  async call<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
    try { return await api<T>(path, { ...opts, token: state.token ?? undefined }) }
    catch (e: any) { if (e.status === 401) this.end(e.message); throw e }
  },
}

export function useClientSession() {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => { subs.delete(cb) } }, clientSession.get)
}
