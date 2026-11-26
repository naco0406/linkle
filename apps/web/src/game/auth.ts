import { create } from 'zustand'
import { kstDate, statsFromDays, streakOn, type DailyDone, type Stats } from '@linkle/core'
import { ApiError } from './api'
import { linkedIdp, PLAYER_KEY, playerId, setLinkedIdp } from './player'
import { STATS_KEY, useStats } from './stats'
import { RUN_KEY } from './store'
import { flushOutbox } from './sync'

// 카카오 로그인의 기기 쪽(설계 문서 18장). 로그인은 새 창(허브 → 카카오)에서 하고,
// 결과는 그 창에서 받지 않고 서버에 물어서 받는다. 홈 화면 앱은 로그인 창과 저장소가 다를 수 있어서다(18.2).
//
//   begin()      새 창을 열고 로그인을 시작한다(누른 순간에 불러야 창이 막히지 않는다)
//   poll()       2초마다, 그리고 화면으로 돌아온 순간 결과를 묻는다
//   choose()     "합칠까요"의 답
//   leave()      이 기기에서 나가기
//   unlink()     연결 끊기

/** 로그인 도중의 요청. 결과를 받기 전에 앱을 닫아도 다음에 열 때 이어서 묻는다 */
const FLOW_KEY = 'linkle:auth:v1'
/** 합치지 않고 카카오 쪽으로 들어갈 때 접어 두는 이 기기의 저장소. 나가기에서 되살린다(18.5) */
const PREV_KEY = 'linkle:prev:v1'
/** 화면을 다시 연 뒤 한 번 보일 알림 */
const NOTE_KEY = 'linkle:auth-note'
/** 플레이어에 딸린 기기 저장소. 갈아 끼우거나 나갈 때 함께 움직인다 */
const PLAYER_KEYS = [PLAYER_KEY, STATS_KEY, RUN_KEY, 'linkle:inbox:v1', 'linkle:sent:v1', 'linkle:sent-seen:v1']

const FLOW_TTL_MS = 10 * 60_000
const POLL_MS = 2_000

export type Summary = { name: string; days: number; streak: number; made: number }
type PlayerOut = { id: string; salt: number; name: string }
type Result =
  | { status: 'waiting' }
  | { status: 'linked' | 'already'; idp: string }
  | { status: 'restored' | 'merged' | 'switched'; idp: string; player: PlayerOut }
  | { status: 'merge'; idp: string; here: Summary; kakao: Summary; merged: Summary }
  | { status: 'cancelled' }
  | { status: 'error'; reason: string }

type Flow = { state: string; secret: string; at: number; url: string }

export type AuthPhase =
  | { kind: 'idle' }
  /** 카카오 창에서 로그인하는 중. opened 가 false 면 창이 막혔다 */
  | { kind: 'waiting'; opened: boolean }
  | { kind: 'merge'; here: Summary; kakao: Summary; merged: Summary }
  /** 합치거나 갈아 끼우는 중 */
  | { kind: 'busy' }

type AuthState = {
  phase: AuthPhase
  /** 지키는 중이면 제공사와 언제부터. 서버에 묻기 전에는 기기에 적어 둔 것으로 그린다 */
  linked: { idp: string; since: number | null } | null
  /** 화면 위에 한 번 보일 알림 */
  note: string | null
}

export const useAuth = create<AuthState>(() => ({
  phase: { kind: 'idle' },
  linked: typeof window === 'undefined' ? null : linkedOnDevice(),
  note: takeNote(),
}))

function linkedOnDevice(): AuthState['linked'] {
  const idp = linkedIdp()
  return idp ? { idp, since: null } : null
}

// ── 서버 ──

async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(15_000),
    })
  } catch {
    throw new ApiError(0, 'network')
  }
  if (res.status === 204) return undefined as T
  const data = (await res.json().catch(() => null)) as (T & { error?: unknown }) | null
  if (!res.ok) throw new ApiError(res.status, typeof data?.error === 'string' ? data.error : 'unknown')
  if (data === null) throw new ApiError(0, 'bad_response')
  return data
}

function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
async function sha256(text: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))
}

// ── 저장소 ──

function read<T>(key: string, store: Storage = localStorage): T | null {
  try {
    return JSON.parse(store.getItem(key) ?? 'null') as T | null
  } catch {
    return null
  }
}
function write(key: string, value: unknown, store: Storage = localStorage): void {
  try {
    if (value === null) store.removeItem(key)
    else store.setItem(key, typeof value === 'string' ? value : JSON.stringify(value))
  } catch {
    // 저장소를 쓸 수 없는 환경. 이번 화면에서만 이어진다
  }
}

function savedFlow(): Flow | null {
  const f = read<Flow>(FLOW_KEY)
  return f && typeof f.state === 'string' && typeof f.secret === 'string' && Date.now() - f.at < FLOW_TTL_MS ? f : null
}

function takeNote(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const n = sessionStorage.getItem(NOTE_KEY)
    sessionStorage.removeItem(NOTE_KEY)
    return n
  } catch {
    return null
  }
}

// ── 로그인 ──

let timer: ReturnType<typeof setInterval> | undefined
let asking = false

/**
 * 로그인을 시작한다. 누른 순간(같은 이벤트 안)에 새 창부터 열어야 브라우저가 막지 않는다.
 * 서버가 허브 주소를 주면 그 창을 카카오로 보낸다. 창이 막혔으면 시트의 "카카오 창 열기"로 다시 연다.
 */
export async function begin(): Promise<void> {
  if (useAuth.getState().phase.kind !== 'idle') return
  const win = window.open('', '_blank')
  // 로그인 창이 링클 창을 건드리지 못하게 끊는다
  if (win) win.opener = null
  useAuth.setState({ phase: { kind: 'waiting', opened: Boolean(win) } })
  try {
    // 합치게 되면 이 기기의 판이 옮겨진다. 아직 보내지 못한 완료가 있으면 먼저 보낸다(18.4)
    await flushOutbox(false).catch(() => {})
    const secret = b64url(crypto.getRandomValues(new Uint8Array(32)))
    const { state, url } = await api<{ state: string; url: string }>('/api/auth/start', { body: { playerId: playerId(), pollSecretHash: await sha256(secret) } })
    write(FLOW_KEY, { state, secret, at: Date.now(), url } satisfies Flow)
    if (win) win.location.href = url
    watch()
  } catch (e) {
    win?.close()
    useAuth.setState({ phase: { kind: 'idle' } })
    if (e instanceof ApiError && e.code === 'linked') {
      // 다른 탭이나 기기에서 이미 지키는 중이 됐다
      await refresh()
      return
    }
    useAuth.setState({ note: '로그인을 시작하지 못했어요. 잠시 뒤 다시 해 주세요' })
  }
}

/** 창이 막혔거나 실수로 닫았을 때. 같은 로그인(10분)을 다시 연다 */
export function reopen(): void {
  const flow = savedFlow()
  if (!flow) return cancel()
  const win = window.open(flow.url, '_blank')
  if (win) win.opener = null
  useAuth.setState({ phase: { kind: 'waiting', opened: Boolean(win) } })
}

/** 기다리기를 그만둔다. 서버의 요청은 10분 뒤 저절로 지워진다 */
export function cancel(): void {
  write(FLOW_KEY, null)
  stopWatching()
  useAuth.setState({ phase: { kind: 'idle' } })
}

function watch(): void {
  stopWatching()
  timer = setInterval(() => void poll(), POLL_MS)
}
function stopWatching(): void {
  clearInterval(timer)
  timer = undefined
}

/** 결과를 묻는다. 기다리는 중이 아니어도 저장된 요청이 있으면 묻는다(앱을 닫았다 연 경우) */
export async function poll(): Promise<void> {
  const flow = savedFlow()
  if (!flow) {
    if (useAuth.getState().phase.kind === 'waiting') {
      cancel()
      useAuth.setState({ note: '로그인 시간이 지났어요. 다시 해 주세요' })
    }
    return
  }
  if (asking) return
  asking = true
  try {
    const r = await api<Result>(`/api/auth/result?state=${encodeURIComponent(flow.state)}&secret=${encodeURIComponent(flow.secret)}`)
    await settle(r)
  } catch (e) {
    // 지난 요청이면 그만둔다. 연결이 끊긴 것이면 다음에 다시 묻는다
    if (e instanceof ApiError && e.status === 404) cancel()
  } finally {
    asking = false
  }
}

async function settle(r: Result): Promise<void> {
  switch (r.status) {
    case 'waiting':
      // 앱을 다시 열었는데 아직 로그인 중이면 기다리기 시트를 다시 보인다
      if (useAuth.getState().phase.kind === 'idle') useAuth.setState({ phase: { kind: 'waiting', opened: true } })
      if (!timer) watch()
      return
    case 'linked':
    case 'already':
      done()
      setLinkedIdp(r.idp)
      useAuth.setState({ phase: { kind: 'idle' }, linked: { idp: r.idp, since: Date.now() }, note: '카카오로 지키는 중이에요' })
      return
    case 'merge':
      stopWatching()
      useAuth.setState({ phase: { kind: 'merge', here: r.here, kakao: r.kakao, merged: r.merged } })
      return
    case 'restored':
    case 'merged':
    case 'switched':
      done()
      await adopt(r.player, r.idp, r.status)
      return
    case 'cancelled':
      done()
      useAuth.setState({ phase: { kind: 'idle' } })
      return
    case 'error':
      done()
      useAuth.setState({
        phase: { kind: 'idle' },
        note: r.reason === 'linked_elsewhere' ? '이 기기는 이미 다른 카카오로 지키는 중이에요' : '로그인하지 못했어요. 잠시 뒤 다시 해 주세요',
      })
  }
}

function done(): void {
  write(FLOW_KEY, null)
  stopWatching()
}

/** "합칠까요"의 답. 시트를 내리면 아무것도 바꾸지 않는다(cancel) */
export async function choose(choice: 'merge' | 'switch'): Promise<void> {
  const flow = savedFlow()
  if (!flow) {
    cancel()
    useAuth.setState({ note: '로그인 시간이 지났어요. 다시 해 주세요' })
    return
  }
  useAuth.setState({ phase: { kind: 'busy' } })
  try {
    const r = await api<{ status: 'merged' | 'switched'; player: PlayerOut }>('/api/auth/merge', { body: { state: flow.state, secret: flow.secret, choice } })
    done()
    await adopt(r.player, 'kakao', r.status)
  } catch {
    done()
    useAuth.setState({ phase: { kind: 'idle' }, note: '로그인하지 못했어요. 잠시 뒤 다시 해 주세요' })
  }
}

/**
 * 이 기기를 카카오 쪽 플레이어로 갈아 끼운다(18.5).
 *  - restored · merged: 이 기기의 판은 서버에서 그쪽으로 옮겨졌다. 내 기록은 서버 기록과 이 기기의 기록을 합쳐 다시 만든다
 *  - switched: 이 기기의 저장소를 접어 두고(나가기에서 되살린다) 카카오 쪽 기록만으로 시작한다
 * 저장소를 바꾼 뒤 화면을 다시 연다. 모든 저장소가 새 플레이어로 다시 읽힌다.
 */
async function adopt(player: PlayerOut, idp: string | null, how: 'restored' | 'merged' | 'switched'): Promise<void> {
  useAuth.setState({ phase: { kind: 'busy' } })
  let server: DailyDone[] = []
  try {
    server = (await api<{ daily: DailyDone[] }>(`/api/me/records?playerId=${player.id}`)).daily
  } catch {
    // 기록을 받지 못해도 갈아 끼운다. 이 기기의 기록으로 시작하고, 다음 판부터 서버와 같아진다
  }
  const here = useStats.getState().stats
  const days = how === 'switched' ? server : [...server, ...Object.entries(here.recent).map(([date, r]) => ({ date, ...r }))]
  const stats: Stats = statsFromDays(days)

  if (how === 'switched') {
    const prev: Record<string, string | null> = {}
    for (const k of PLAYER_KEYS) prev[k] = localStorage.getItem(k)
    write(PREV_KEY, prev)
    for (const k of PLAYER_KEYS) write(k, null)
  }
  write(PLAYER_KEY, { id: player.id, salt: player.salt, ...(idp ? { linked: idp } : {}) })
  write(STATS_KEY, { state: { stats, celebrate: null }, version: 1 })
  const streak = streakOn(stats, kstDate(Date.now())).count
  const numbers = stats.played > 0 ? ` · ${stats.played}일${streak > 1 ? `, ${streak}일 연속` : ''}` : ''
  const note = `${how === 'merged' ? '기록을 합쳤어요' : '카카오 기록을 불러왔어요'}${numbers}`
  write(NOTE_KEY, note, sessionStorage)
  location.replace('/me')
}

/** 이 기기에서 나가기. 접어 둔 기록이 있으면 되살리고, 없으면 새 익명 플레이어로 시작한다. 카카오 연결은 그대로다 */
export function leave(): void {
  const prev = read<Record<string, string | null>>(PREV_KEY)
  for (const k of PLAYER_KEYS) write(k, null)
  if (prev) for (const k of PLAYER_KEYS) if (typeof prev[k] === 'string') localStorage.setItem(k, prev[k])
  write(PREV_KEY, null)
  write(FLOW_KEY, null)
  write(NOTE_KEY, '이 기기에서 나갔어요. 기록은 카카오에 그대로 있어요', sessionStorage)
  location.replace('/me')
}

/** 연결 끊기. 연결 정보만 지우고 기록은 이 기기와 서버에 그대로 남는다 */
export async function unlink(): Promise<void> {
  try {
    await api<void>('/api/auth/identity', { method: 'DELETE', body: { playerId: playerId() } })
    setLinkedIdp(null)
    useAuth.setState({ linked: null, note: '카카오 연결을 끊었어요' })
  } catch {
    useAuth.setState({ note: '연결을 끊지 못했어요. 잠시 뒤 다시 해 주세요' })
  }
}

/** 서버와 맞춘다(내 페이지를 열 때). 다른 기기에서 끊었거나, 이 기기가 이미 다른 플레이어에 합쳐졌을 수 있다 */
export async function refresh(): Promise<void> {
  try {
    const me = await api<{ linked: { idp: string; since: number } | null; mergedInto: (PlayerOut & { idp: string | null }) | null }>(`/api/auth/me?playerId=${playerId()}`)
    // 다른 탭이 합친 뒤 이 탭의 저장소가 따라오지 못했다. 합친 쪽으로 옮긴다
    if (me.mergedInto && !savedFlow()) return adopt(me.mergedInto, me.mergedInto.idp, 'restored')
    setLinkedIdp(me.linked?.idp ?? null)
    useAuth.setState({ linked: me.linked })
  } catch {
    // 서버에 닿지 못하면 기기에 적어 둔 것으로 그린다
  }
}

export const clearNote = () => useAuth.setState({ note: null })

/** 앱을 열 때: 결과를 받기 전에 닫았던 로그인이 있으면 이어서 묻고, 화면으로 돌아오는 순간마다 묻는다 */
export function startAuth(): void {
  if (typeof window === 'undefined') return
  if (savedFlow()) void poll()
  const again = () => {
    if (document.visibilityState === 'visible' && savedFlow()) void poll()
  }
  document.addEventListener('visibilitychange', again)
  window.addEventListener('focus', again)
  window.addEventListener('pageshow', again)
  // 다른 탭이 로그인하거나 갈아 끼웠으면 이 탭도 따라간다
  window.addEventListener('storage', e => {
    if (e.key === PLAYER_KEY) useAuth.setState({ linked: linkedOnDevice() })
  })
}
