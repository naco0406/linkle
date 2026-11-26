import { TODAY } from './world.mjs'
export async function handle({ url, method }) {
  const p = url.pathname
  if (p === '/api/today') return { json: { date: TODAY, number: 14, resetsAt: Date.now() + 3 * 3600_000, serverNow: Date.now(), finishedCount: 61 } }
  if (method !== 'GET') return { json: { ok: true } }
}
