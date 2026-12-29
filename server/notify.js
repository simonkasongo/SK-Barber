// Notifications admin : cloche du tableau de bord (table notifications) + push sur le téléphone via ntfy (https://ntfy.sh)
import { waitUntil } from '@vercel/functions'
import { run, getSetting, afterCommit } from './db.js'

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
/** '2027-01-09' → 'samedi 09/01/2027' (jour de la semaine + jour/mois/année) */
export function fmtDateFr(iso) {
  const [y, m, d] = String(iso).split('-')
  if (!(y && m && d)) return String(iso)
  const wd = new Date(Date.UTC(+y, +m - 1, +d)).getUTCDay()
  return `${DAYS[wd]} ${d}/${m}/${y}`
}

const TOPIC_RE = /^[A-Za-z0-9_-]{1,64}$/
export const isValidTopic = (t) => t === '' || TOPIC_RE.test(t)

/** Envoie un message ntfy. Ne lève jamais : une panne réseau ne doit pas bloquer une réservation. */
export async function sendPush(message, { title = 'SK Barber', tags = 'scissors', priority = 'high', topic } = {}) {
  try {
    topic ??= await getSetting('ntfy_topic')
    if (!topic || process.env.SKB_TEST) return false
    const server = ((await getSetting('ntfy_server')) || 'https://ntfy.sh').replace(/\/+$/, '')
    const r = await fetch(`${server}/${topic}`, {
      method: 'POST', body: message, signal: AbortSignal.timeout(8000),
      headers: { Title: title, Tags: tags, Priority: priority },
    })
    if (!r.ok) console.error(`[ntfy] HTTP ${r.status}`)
    return r.ok
  } catch (e) {
    console.error('[ntfy] échec :', e.message)
    return false
  }
}

/**
 * Enregistre la notification et l'envoie au téléphone une fois la transaction validée (rien n'est envoyé si elle échoue).
 * Sur Vercel, waitUntil laisse l'envoi se terminer après la réponse HTTP (sinon la fonction serait gelée).
 */
export async function notify(message, tags) {
  await run('INSERT INTO notifications (message) VALUES (?)', message)
  afterCommit(() => { waitUntil(sendPush(message, { tags })) })
}
