export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

/** token : jeton de session de l'espace « Mes RDV » (envoyé dans l'en-tête Authorization). */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; token?: string; keepalive?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {}
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`
  let res: Response
  try {
    res = await fetch('/api' + path, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
      keepalive: opts.keepalive,
    })
  } catch {
    throw new ApiError(0, 'Connexion impossible au serveur. Vérifiez votre connexion et réessayez.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'Une erreur est survenue.')
  return data as T
}

export interface Service { id: number; name: string; price: number; duration: number; isActive?: boolean; fits?: boolean }
/** « 90 min », « 1 h 30 » : affichée seulement si la durée diffère de l'heure standard */
export const fmtDuration = (m: number) => (m % 60 === 0 ? `${m / 60} h` : m > 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`)
export interface Appt {
  id: number; reference: string; clientId: number; serviceId: number; date: string; startTime: string; endTime: string
  price: number; status: 'confirmed' | 'cancelled' | 'completed' | 'no_show'; source: string; createdAt: string
  firstName: string; phone: string; service: string; clientBlocked: boolean; clientArchived: boolean
}
/** Infos publiques du salon */
export interface SalonInfo { address: string; phone: string; cancelLimitMinutes: number }
