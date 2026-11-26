// 보낸 도전장(설계 문서 17장). 서버에는 "누가 무엇을 보냈나" 목록이 없다. 보낸 코드를 이 기기에 남기고, 결과는 코드로 묻는다.
// 받은 도전장(inbox.ts)과 같은 방식이다. 기기를 바꾸면 잃는다.

export const SENT_KEY = 'linkle:sent:v1'
/** 결과를 이미 본 도착 인원. 늘었으면 "새로"를 붙인다 */
export const SEEN_KEY = 'linkle:sent-seen:v1'
const KEEP = 20

export type SentItem = { code: string; puzzleId: number; at: number }

function read<T>(key: string, fallback: T): T {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null') as unknown
    return (raw ?? fallback) as T
  } catch {
    return fallback
  }
}

export function readSent(): SentItem[] {
  const list = read<unknown>(SENT_KEY, [])
  return Array.isArray(list) ? (list.filter(x => x && typeof x === 'object' && typeof (x as SentItem).code === 'string') as SentItem[]) : []
}

export function rememberSent(item: SentItem): void {
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify([item, ...readSent().filter(x => x.code !== item.code)].slice(0, KEEP)))
  } catch {
    // 남기지 못해도 도전장은 그대로 보내진다
  }
}

export function seenOf(code: string): number {
  const seen = read<Record<string, number>>(SEEN_KEY, {})
  return typeof seen[code] === 'number' ? seen[code] : 0
}

export function markSeen(code: string, finished: number): void {
  try {
    const seen = read<Record<string, number>>(SEEN_KEY, {})
    const keep = new Set(readSent().map(x => x.code))
    const next = Object.fromEntries(Object.entries({ ...seen, [code]: finished }).filter(([k]) => keep.has(k)))
    localStorage.setItem(SEEN_KEY, JSON.stringify(next))
  } catch {
    // 못 남기면 다음에도 "새로"가 붙는다
  }
}
