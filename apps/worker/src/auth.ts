import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { kstDate, nicknameOf, statsFromDays, streakOn, type DailyDone } from '@linkle/core'
import { HttpError, json, readJson } from './http.ts'
import { isUuid } from './validate.ts'

// 카카오 로그인(설계 문서 18장). 로그인은 직접 만들지 않고 naco.im 로그인 허브(auth-hub)에 표준 OIDC 클라이언트로 붙는다.
// 결과는 리다이렉트로 받지 않고 서버에 물어서 받는다(18.2): iOS 홈 화면 앱은 로그인 창과 저장소가 다를 수 있어서다.
//   POST   /api/auth/start      { playerId, pollSecretHash } → { state, url }
//   GET    /api/auth/callback   허브가 돌아오는 곳. 결과를 auth_states 에 적고 "다 됐어요" 한 장
//   GET    /api/auth/result     ?state&secret → 결과(18.3)
//   POST   /api/auth/merge      { state, secret, choice } → 합치거나 갈아 끼울 플레이어
//   GET    /api/auth/me         ?playerId → 지키는 중인지
//   DELETE /api/auth/identity   { playerId } → 연결 끊기
//   GET    /api/me/records      ?playerId → 오늘의 문제 기록(기기에서 내 기록을 다시 만든다)

export interface AuthEnv {
  DB: D1Database
  HUB_ISSUER?: string
  HUB_CLIENT_ID?: string
  /** 비밀값. 로컬은 .dev.vars, 운영은 wrangler secret */
  HUB_CLIENT_SECRET?: string
  HUB_REDIRECT_URI?: string
  /** 허브의 고르기 화면을 건너뛰고 바로 보낼 제공사. 로컬 가짜 로그인은 'mock' */
  HUB_PROVIDER?: string
}

export type HubConfig = { issuer: string; clientId: string; clientSecret: string; redirectUri: string; provider: string }
export type Claims = { sub: string; idp: string }

/** 허브와 주고받는 일. 테스트는 가짜로 바꾼다 */
export interface Hub {
  config: HubConfig
  /** 인가 코드 → ID 토큰 */
  exchange(code: string, codeVerifier: string): Promise<string>
  /** ID 토큰의 서명 · iss · aud · 알고리즘 · nonce 를 확인한다 */
  verify(idToken: string, nonce: string): Promise<Claims>
}

/** 로그인 도중의 요청이 유효한 시간 */
export const STATE_TTL_MS = 10 * 60_000

export type PlayerOut = { id: string; salt: number; name: string }
export type Summary = { name: string; days: number; streak: number; made: number }
/** auth_states.result 에 적는 것. target · sub 는 기기에 내보내지 않는다 */
type Stored =
  | { status: 'linked'; idp: string }
  | { status: 'already'; idp: string }
  | { status: 'restored'; idp: string; player: PlayerOut }
  | { status: 'merge'; idp: string; target: string; here: Summary; kakao: Summary; merged: Summary }
  | { status: 'merged'; idp: string; player: PlayerOut }
  | { status: 'switched'; idp: string; player: PlayerOut }
  | { status: 'cancelled' }
  | { status: 'error'; reason: string }

// ── 허브 ──

const jwksCache = new Map<string, JWTVerifyGetKey>()

/** 운영 · 로컬의 허브. 설정이 비어 있으면 로그인을 닫는다 */
export function hubOf(env: AuthEnv): Hub {
  const { HUB_ISSUER: issuer, HUB_CLIENT_ID: clientId, HUB_CLIENT_SECRET: clientSecret, HUB_REDIRECT_URI: redirectUri } = env
  if (!issuer || !clientId || !clientSecret || !redirectUri) throw new HttpError(503, 'login_unavailable')
  const config: HubConfig = { issuer, clientId, clientSecret, redirectUri, provider: env.HUB_PROVIDER || 'kakao' }
  // 공개 키는 Worker 메모리에 둔다. 모르는 kid 가 오면 jose 가 한 번 다시 받는다
  let jwks = jwksCache.get(issuer)
  if (!jwks) jwksCache.set(issuer, (jwks = createRemoteJWKSet(new URL(`${issuer}/jwks.json`), { cacheMaxAge: 60 * 60_000 })))
  return {
    config,
    exchange: (code, codeVerifier) => tokenRequest(config, code, codeVerifier),
    verify: (idToken, nonce) => verifyIdToken(idToken, nonce, config, jwks),
  }
}

async function tokenRequest(config: HubConfig, code: string, codeVerifier: string): Promise<string> {
  // client_secret_basic: id 와 비밀은 form 인코딩한 뒤 Basic 으로 묶는다(RFC 6749 2.3.1)
  const basic = btoa(`${encodeURIComponent(config.clientId)}:${encodeURIComponent(config.clientSecret)}`)
  const res = await fetch(`${config.issuer}/token`, {
    method: 'POST',
    headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: config.redirectUri, code_verifier: codeVerifier }),
  })
  if (!res.ok) throw new LoginFailed(`token_${res.status}`)
  const body = (await res.json().catch(() => null)) as { id_token?: unknown } | null
  if (typeof body?.id_token !== 'string') throw new LoginFailed('no_id_token')
  return body.id_token
}

export async function verifyIdToken(idToken: string, nonce: string, config: Pick<HubConfig, 'issuer' | 'clientId'>, jwks: JWTVerifyGetKey): Promise<Claims> {
  let payload
  try {
    ;({ payload } = await jwtVerify(idToken, jwks, { issuer: config.issuer, audience: config.clientId, algorithms: ['RS256'] }))
  } catch {
    throw new LoginFailed('id_token')
  }
  if (payload.nonce !== nonce) throw new LoginFailed('nonce')
  const sub = payload.sub
  const idp = payload.idp
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > 255) throw new LoginFailed('sub')
  if (typeof idp !== 'string' || !/^[a-z]{2,16}$/.test(idp)) throw new LoginFailed('idp')
  return { sub, idp }
}

export class LoginFailed extends Error {}

// ── 작은 도구 ──

function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)))
export async function sha256(text: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))
}
/** 32바이트를 base64url 로 쓴 것(43글자). 기기가 만든 poll_secret 과 그 해시의 모양이다 */
const TOKEN = /^[A-Za-z0-9_-]{43}$/

/** 같은 길이의 두 문자열을 시간 차 없이 견준다 */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

// ── 플레이어 ──

/** 이 플레이어가 다른 플레이어에 합쳐졌으면 그쪽 id. 늦게 오는 요청이 따라간다(18.4) */
export async function mergedInto(db: D1Database, playerId: string): Promise<string | null> {
  const row = await db.prepare('SELECT merged_into FROM players WHERE id = ?1').bind(playerId).first<{ merged_into: string | null }>()
  return row?.merged_into ?? null
}

/** 합쳐졌으면 합친 쪽, 아니면 그대로 */
export async function effectivePlayer(db: D1Database, playerId: string): Promise<string> {
  return (await mergedInto(db, playerId)) ?? playerId
}

async function playerOut(db: D1Database, id: string): Promise<PlayerOut> {
  const row = await db.prepare('SELECT name, salt FROM players WHERE id = ?1').bind(id).first<{ name: string; salt: number }>()
  return { id, salt: row?.salt ?? 0, name: row?.name ?? nicknameOf(id) }
}

const ensurePlayer = (db: D1Database, id: string, now: number) =>
  db.prepare('INSERT INTO players (id, name, created_at, salt) VALUES (?1, ?2, ?3, 0) ON CONFLICT (id) DO NOTHING').bind(id, nicknameOf(id), now)

/** 기록이 있는지: 끝낸 판이 하나라도 있거나 낸 문제가 있다. 시작만 한 판은 치지 않는다(18.3) */
export async function hasRecords(db: D1Database, playerId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT EXISTS (SELECT 1 FROM runs WHERE player_id = ?1 AND finished_at IS NOT NULL) OR EXISTS (SELECT 1 FROM puzzles WHERE author_id = ?1) AS has')
    .bind(playerId)
    .first<{ has: number }>()
  return Boolean(row?.has)
}

/** 오늘의 문제를 그날 끝낸 기록. 내 기록(연속 · 달력 · 분포)을 다시 만드는 재료다 */
export async function dailyRecords(db: D1Database, playerId: string): Promise<DailyDone[]> {
  const { results } = await db
    .prepare(
      `SELECT p.date AS date, r.moves AS moves, r.duration_ms AS ms FROM runs r JOIN puzzles p ON p.id = r.puzzle_id
        WHERE r.player_id = ?1 AND r.mode = 'daily' AND r.ranked = 1 AND r.finished_at IS NOT NULL AND p.date IS NOT NULL
        ORDER BY p.date`,
    )
    .bind(playerId)
    .all<{ date: string; moves: number | null; ms: number | null }>()
  return results.map(r => ({ date: r.date, moves: r.moves ?? 0, ms: r.ms ?? 0 }))
}

async function madeCount(db: D1Database, playerId: string): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM puzzles WHERE author_id = ?1 AND kind = 'community'`).bind(playerId).first<{ n: number }>()
  return row?.n ?? 0
}

function summarize(name: string, days: DailyDone[], made: number, today: string): Summary {
  const stats = statsFromDays(days)
  return { name, days: stats.played, streak: streakOn(stats, today).count, made }
}

/** "합칠까요"의 세 칸: 이 기기 · 카카오 · 합치면(18.4). 합치면 이름은 카카오 쪽 */
export async function mergePreview(db: D1Database, here: string, kakao: string, now: number): Promise<{ here: Summary; kakao: Summary; merged: Summary }> {
  const today = kstDate(now)
  const [hd, kd, hm, km, hp, kp] = await Promise.all([dailyRecords(db, here), dailyRecords(db, kakao), madeCount(db, here), madeCount(db, kakao), playerOut(db, here), playerOut(db, kakao)])
  return {
    here: summarize(hp.name, hd, hm, today),
    kakao: summarize(kp.name, kd, km, today),
    merged: summarize(kp.name, [...kd, ...hd], hm + km, today),
  }
}

/**
 * 플레이어 from 을 to 에 합친다(18.4). 한 트랜잭션(batch)이다. 방향은 늘 이 기기 → 카카오 쪽.
 *  - 같은 문제에 양쪽 다 순위에 드는 판이 있으면 하나만 남긴다: 끝낸 판이 먼저, 둘 다 끝냈으면 먼저 끝낸 판(같으면 먼저 시작한 판)
 *  - 판, 낸 문제, 도전장, 신고를 옮기고 from 에 merged_into 를 적는다. 지난 집계(daily_stats)와 도전 수는 그대로 둔다
 */
export async function mergePlayers(db: D1Database, from: string, to: string, now: number): Promise<void> {
  if (from === to) return
  await db.batch([
    ensurePlayer(db, from, now),
    ensurePlayer(db, to, now),
    db
      .prepare(
        `UPDATE runs SET ranked = 0 WHERE id IN (
           SELECT r.id FROM runs r JOIN runs o
             ON o.puzzle_id = r.puzzle_id AND o.ranked = 1 AND o.player_id IN (?1, ?2) AND o.player_id != r.player_id
            WHERE r.ranked = 1 AND r.player_id IN (?1, ?2) AND (
              (r.finished_at IS NULL AND o.finished_at IS NOT NULL)
              OR (r.finished_at IS NOT NULL AND o.finished_at IS NOT NULL
                  AND (r.finished_at > o.finished_at OR (r.finished_at = o.finished_at AND (r.started_at > o.started_at OR (r.started_at = o.started_at AND r.id > o.id)))))
              OR (r.finished_at IS NULL AND o.finished_at IS NULL
                  AND (r.started_at > o.started_at OR (r.started_at = o.started_at AND r.id > o.id)))
            ))`,
      )
      .bind(from, to),
    db.prepare('UPDATE runs SET player_id = ?2 WHERE player_id = ?1').bind(from, to),
    db.prepare('UPDATE puzzles SET author_id = ?2 WHERE author_id = ?1').bind(from, to),
    db.prepare('UPDATE challenges SET player_id = ?2 WHERE player_id = ?1').bind(from, to),
    db.prepare('DELETE FROM reports WHERE player_id = ?1 AND puzzle_id IN (SELECT puzzle_id FROM reports WHERE player_id = ?2)').bind(from, to),
    db.prepare('UPDATE reports SET player_id = ?2 WHERE player_id = ?1').bind(from, to),
    db.prepare('UPDATE players SET merged_into = ?2 WHERE merged_into = ?1 OR id = ?1').bind(from, to),
  ])
}

// ── 로그인 결과 정하기 ──

/**
 * 콜백에서 확인한 로그인(iss, sub)과 이 기기의 플레이어로 결과를 정한다(18.3).
 *  - 처음 보는 로그인: 이 기기에 잇는다 → linked
 *  - 이 기기에 이미 이어져 있다 → already
 *  - 다른 플레이어에 이어져 있다: 이 기기에 기록이 없으면 조용히 합치고 → restored, 있으면 묻는다 → merge
 */
export async function settleLogin(db: D1Database, playerId: string, iss: string, claims: Claims, now: number): Promise<Stored> {
  const owner = await db.prepare('SELECT player_id FROM identities WHERE iss = ?1 AND sub = ?2').bind(iss, claims.sub).first<{ player_id: string }>()
  const mine = await db.prepare('SELECT iss, sub FROM identities WHERE player_id = ?1').bind(playerId).first<{ iss: string; sub: string }>()
  if (owner?.player_id === playerId) return { status: 'already', idp: claims.idp }
  // 한 플레이어에 로그인은 하나다. 이 기기가 다른 로그인으로 지키는 중이면 거절한다
  if (mine) return { status: 'error', reason: 'linked_elsewhere' }
  if (!owner) {
    const inserted = await db.batch([
      ensurePlayer(db, playerId, now),
      db.prepare('INSERT INTO identities (iss, sub, idp, player_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT DO NOTHING').bind(iss, claims.sub, claims.idp, playerId, now),
    ])
    // 같은 로그인이 동시에 다른 기기에서 먼저 이어졌으면 처음부터 다시 정한다
    if ((inserted[1]?.meta.changes ?? 0) === 0) return settleLogin(db, playerId, iss, claims, now)
    return { status: 'linked', idp: claims.idp }
  }
  const target = owner.player_id
  if (await hasRecords(db, playerId)) {
    return { status: 'merge', idp: claims.idp, target, ...(await mergePreview(db, playerId, target, now)) }
  }
  await mergePlayers(db, playerId, target, now)
  return { status: 'restored', idp: claims.idp, player: await playerOut(db, target) }
}

/** 기기에 내보내는 모양. 합칠 상대의 id 는 고르기 전에는 내보내지 않는다 */
function publicResult(r: Stored): Record<string, unknown> {
  if (r.status === 'merge') return { status: 'merge', idp: r.idp, here: r.here, kakao: r.kakao, merged: r.merged }
  return r
}

// ── 경로 ──

export type AdminPurpose = 'admin-login' | 'admin-link'
/** 관리자 화면의 카카오 로그인이 끝났을 때(admin.ts). 확인한 로그인을 받아 쿠키와 이동할 곳을 정한다 */
export type AdminFinish = (purpose: AdminPurpose, iss: string, claims: Claims) => Promise<Response>
type Deps = { hub?: Hub; now?: () => number; admin?: AdminFinish }

export async function authRoute(request: Request, env: AuthEnv, path: string, deps: Deps = {}): Promise<Response> {
  const now = deps.now?.() ?? Date.now()
  const hub = () => deps.hub ?? hubOf(env)
  switch (path) {
    case '/api/auth/start':
      allow(request, 'POST')
      return start(request, env.DB, hub(), now)
    case '/api/auth/callback':
      allow(request, 'GET')
      return callback(request, env.DB, hub(), now, deps.admin)
    case '/api/auth/result':
      allow(request, 'GET')
      return result(request, env.DB, now)
    case '/api/auth/merge':
      allow(request, 'POST')
      return merge(request, env.DB, now)
    case '/api/auth/me':
      allow(request, 'GET')
      return me(request, env.DB)
    case '/api/auth/identity':
      allow(request, 'DELETE')
      return unlink(request, env.DB)
    case '/api/me/records':
      allow(request, 'GET')
      return records(request, env.DB)
  }
  throw new HttpError(404, 'not_found')
}

function allow(request: Request, method: string): void {
  if (request.method !== method) throw new HttpError(405, 'method_not_allowed')
}

async function body(request: Request): Promise<Record<string, unknown>> {
  const b = await readJson(request, 2048)
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new HttpError(400, 'invalid_body')
  return b as Record<string, unknown>
}

function player(v: unknown): string {
  if (!isUuid(v)) throw new HttpError(400, 'invalid_player')
  return v.toLowerCase()
}

const queryPlayer = (request: Request) => player(new URL(request.url).searchParams.get('playerId'))

async function start(request: Request, db: D1Database, hub: Hub, now: number): Promise<Response> {
  const b = await body(request)
  const playerId = await effectivePlayer(db, player(b.playerId))
  if (typeof b.pollSecretHash !== 'string' || !TOKEN.test(b.pollSecretHash)) throw new HttpError(400, 'invalid_secret')
  const linked = await db.prepare('SELECT 1 AS x FROM identities WHERE player_id = ?1').bind(playerId).first()
  if (linked) throw new HttpError(409, 'linked')

  const { state, url } = await newState(db, hub, { playerId, secretHash: b.pollSecretHash, purpose: 'player' }, now)
  return json({ state, url })
}

/** 로그인 도중의 요청을 만들고 허브의 authorize 주소를 돌려준다 */
async function newState(db: D1Database, hub: Hub, row: { playerId: string; secretHash: string; purpose: string }, now: number): Promise<{ state: string; url: string }> {
  const state = randomToken()
  const nonce = randomToken()
  const codeVerifier = randomToken()
  await db
    .prepare('INSERT INTO auth_states (state, player_id, poll_secret_hash, nonce, code_verifier, created_at, expires_at, purpose) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)')
    .bind(state, row.playerId, row.secretHash, nonce, codeVerifier, now, now + STATE_TTL_MS, row.purpose)
    .run()
  const { config } = hub
  const url = new URL(`${config.issuer}/authorize`)
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    scope: 'openid',
    state,
    nonce,
    code_challenge: await sha256(codeVerifier),
    code_challenge_method: 'S256',
    provider: config.provider,
  }).toString()
  return { state, url: url.toString() }
}

// ── 관리자 화면의 카카오 로그인 (18.13) ──
// 관리자 화면은 데스크톱 브라우저에서 쓰므로 홈 화면 앱 문제가 없다. 그래서 결과를 묻지 않고 같은 창에서 돌아온다.
// 대신 시작한 브라우저와 돌아온 브라우저가 같아야 한다: 시작할 때 쿠키에 비밀을 두고, 돌아왔을 때 그 해시를 견준다.

const BIND = 'linkle_auth_bind'
const bindCookie = (value: string, maxAge: number) => `${BIND}=${value}; Path=/api/auth/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`

/** 관리자 로그인을 시작한다: 이 브라우저에 묶은 요청을 만들고 허브로 보낸다 */
export async function startAdmin(env: AuthEnv, purpose: AdminPurpose, deps: { hub?: Hub; now?: number } = {}): Promise<Response> {
  const hub = deps.hub ?? hubOf(env)
  const bind = randomToken()
  const { url } = await newState(env.DB, hub, { playerId: 'admin', secretHash: await sha256(bind), purpose }, deps.now ?? Date.now())
  return new Response(null, { status: 302, headers: { location: url, 'set-cookie': bindCookie(bind, STATE_TTL_MS / 1000), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } })
}

async function adminCallback(request: Request, db: D1Database, hub: Hub, row: StateRow, admin?: AdminFinish): Promise<Response> {
  const q = new URL(request.url).searchParams
  const back = (kakao: string) => new Response(null, { status: 302, headers: { location: `/admin?kakao=${kakao}`, 'set-cookie': bindCookie('', 0), 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } })
  // 한 번 쓴 요청은 다시 받지 않는다
  const used = await db.prepare(`UPDATE auth_states SET result = '{"status":"used"}' WHERE state = ?1 AND result IS NULL`).bind(row.state).run()
  if ((used.meta.changes ?? 0) === 0) return back('expired')
  const cookie = (request.headers.get('cookie') ?? '').split(/;\s*/).find(c => c.startsWith(`${BIND}=`))?.slice(BIND.length + 1) ?? ''
  if (!TOKEN.test(cookie) || !same(await sha256(cookie), row.poll_secret_hash)) return back('failed')
  if (q.get('iss') !== hub.config.issuer) return back('failed')
  if (q.get('error')) return back(q.get('error') === 'access_denied' ? 'cancelled' : 'failed')
  try {
    const code = q.get('code')
    if (!code) throw new LoginFailed('no_code')
    const claims = await hub.verify(await hub.exchange(code, row.code_verifier), row.nonce)
    if (!admin) return back('failed')
    const res = await admin(row.purpose as AdminPurpose, hub.config.issuer, claims)
    res.headers.append('set-cookie', bindCookie('', 0))
    return res
  } catch (e) {
    if (!(e instanceof LoginFailed)) console.error('관리자 로그인 실패', e)
    return back('failed')
  }
}

type StateRow = { state: string; player_id: string; poll_secret_hash: string; nonce: string; code_verifier: string; result: string | null; expires_at: number; purpose: string }

async function findState(db: D1Database, state: string | null, now: number): Promise<StateRow | null> {
  if (!state || !TOKEN.test(state)) return null
  const row = await db.prepare('SELECT * FROM auth_states WHERE state = ?1').bind(state).first<StateRow>()
  return row && row.expires_at > now ? row : null
}

async function callback(request: Request, db: D1Database, hub: Hub, now: number, admin?: AdminFinish): Promise<Response> {
  const q = new URL(request.url).searchParams
  const row = await findState(db, q.get('state'), now)
  if (!row) return page('expired')
  if (row.purpose !== 'player') return adminCallback(request, db, hub, row, admin)
  // 새로 고침이나 두 번 온 콜백: 이미 정한 결과를 그대로 보여 준다
  if (row.result) return page(pageOf(JSON.parse(row.result) as Stored))

  let stored: Stored
  // 허브는 돌아올 때 iss 를 붙인다(RFC 9207). 다른 곳에서 온 응답은 받지 않는다
  if (q.get('iss') !== hub.config.issuer) stored = { status: 'error', reason: 'iss' }
  else if (q.get('error')) stored = q.get('error') === 'access_denied' ? { status: 'cancelled' } : { status: 'error', reason: 'hub_error' }
  else {
    const code = q.get('code')
    try {
      if (!code) throw new LoginFailed('no_code')
      const idToken = await hub.exchange(code, row.code_verifier)
      const claims = await hub.verify(idToken, row.nonce)
      stored = await settleLogin(db, row.player_id, hub.config.issuer, claims, now)
    } catch (e) {
      if (!(e instanceof LoginFailed)) console.error('로그인 콜백 실패', e)
      stored = { status: 'error', reason: e instanceof LoginFailed ? e.message : 'internal' }
    }
  }
  // 먼저 온 콜백의 결과를 남긴다
  await db.prepare('UPDATE auth_states SET result = ?2 WHERE state = ?1 AND result IS NULL').bind(row.state, JSON.stringify(stored)).run()
  const saved = await db.prepare('SELECT result FROM auth_states WHERE state = ?1').bind(row.state).first<{ result: string }>()
  return page(pageOf(saved ? (JSON.parse(saved.result) as Stored) : stored))
}

/** 결과를 묻는다. state 만 훔친 사람은 받을 수 없다: 기기만 아는 비밀의 해시가 맞아야 한다(18.2) */
async function result(request: Request, db: D1Database, now: number): Promise<Response> {
  const q = new URL(request.url).searchParams
  const row = await owned(db, q.get('state'), q.get('secret'), now)
  if (!row.result) return json({ status: 'waiting' })
  return json(publicResult(JSON.parse(row.result) as Stored))
}

async function owned(db: D1Database, state: string | null, secret: unknown, now: number): Promise<StateRow> {
  const row = await findState(db, state, now)
  if (!row || row.purpose !== 'player') throw new HttpError(404, 'state_not_found')
  if (typeof secret !== 'string' || !TOKEN.test(secret) || !same(await sha256(secret), row.poll_secret_hash)) throw new HttpError(404, 'state_not_found')
  return row
}

/** "합칠까요"의 답. merge 는 이 기기 → 카카오 쪽으로 합치고, switch 는 이 기기를 그대로 두고 카카오 쪽으로 갈아 끼운다 */
async function merge(request: Request, db: D1Database, now: number): Promise<Response> {
  const b = await body(request)
  const row = await owned(db, typeof b.state === 'string' ? b.state : null, b.secret, now)
  const stored = row.result ? (JSON.parse(row.result) as Stored) : null
  // 같은 답이 두 번 와도 처음 결과를 준다
  if (stored?.status === 'merged' || stored?.status === 'switched') return json({ status: stored.status, player: stored.player })
  if (stored?.status !== 'merge') throw new HttpError(409, 'not_asked')
  if (b.choice !== 'merge' && b.choice !== 'switch') throw new HttpError(400, 'invalid_choice')
  // 묻는 사이 연결이 바뀌었으면(다른 기기에서 끊었다) 다시 로그인하게 한다
  const still = await db.prepare('SELECT 1 AS x FROM identities WHERE player_id = ?1').bind(stored.target).first()
  if (!still) throw new HttpError(409, 'changed')
  if (b.choice === 'merge') await mergePlayers(db, row.player_id, stored.target, now)
  const next = { status: b.choice === 'merge' ? ('merged' as const) : ('switched' as const), idp: stored.idp, player: await playerOut(db, stored.target) }
  await db.prepare('UPDATE auth_states SET result = ?2 WHERE state = ?1').bind(row.state, JSON.stringify(next)).run()
  return json({ status: next.status, player: next.player })
}

async function me(request: Request, db: D1Database): Promise<Response> {
  const playerId = queryPlayer(request)
  const row = await db.prepare('SELECT idp, created_at FROM identities WHERE player_id = ?1').bind(playerId).first<{ idp: string; created_at: number }>()
  // 이 기기가 이미 다른 플레이어에 합쳐졌으면(다른 탭이 합쳤다) 그쪽을 알려 준다. 기기가 따라 옮긴다
  const target = await mergedInto(db, playerId)
  const owner = target ? await db.prepare('SELECT idp FROM identities WHERE player_id = ?1').bind(target).first<{ idp: string }>() : null
  return json({ linked: row ? { idp: row.idp, since: row.created_at } : null, mergedInto: target ? { ...(await playerOut(db, target)), idp: owner?.idp ?? null } : null })
}

/** 연결 끊기. 지우는 것은 연결 정보 한 줄이고, 기록은 이 플레이어에 그대로 남는다(18.1) */
async function unlink(request: Request, db: D1Database): Promise<Response> {
  const playerId = player((await body(request)).playerId)
  await db.prepare('DELETE FROM identities WHERE player_id = ?1').bind(playerId).run()
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
}

async function records(request: Request, db: D1Database): Promise<Response> {
  return json({ daily: await dailyRecords(db, queryPlayer(request)) })
}

/** 지난 로그인 요청을 지운다(매시 예약 작업) */
export async function cleanupAuth(db: D1Database, now: number): Promise<string> {
  const r = await db.prepare('DELETE FROM auth_states WHERE expires_at < ?1').bind(now).run()
  return `${r.meta.changes ?? 0}개 지움`
}

// ── 콜백 한 장 ──

type PageKind = 'done' | 'cancelled' | 'failed' | 'expired'

function pageOf(r: Stored): PageKind {
  return r.status === 'cancelled' ? 'cancelled' : r.status === 'error' ? 'failed' : 'done'
}

const PAGES: Record<PageKind, [string, string]> = {
  done: ['다 됐어요', '이 창을 닫고 링클로 돌아가 주세요.<br>링클이 로그인 결과를 이어서 보여 줘요.'],
  cancelled: ['로그인을 그만뒀어요', '이 창을 닫으면 링클은 그대로예요.<br>다음에 다시 지켜 둘 수 있어요.'],
  failed: ['로그인하지 못했어요', '이 창을 닫고 링클에서 다시 해 주세요.'],
  expired: ['로그인 시간이 지났어요', '이 창을 닫고 링클에서 다시 해 주세요.'],
}

/**
 * 로그인 창이 끝나는 한 장. 창을 닫으려고 해 보고, 링클로 가는 링크는 두지 않는다:
 * iOS 홈 화면 앱이면 그 링크가 다른 저장소의 링클(사파리)을 열기 때문이다(18.6).
 */
function page(kind: PageKind): Response {
  const [title, body] = PAGES[kind]
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title} · 링클</title><link rel="icon" href="/favicon.svg">
<style>
html,body{margin:0;height:100%;background:#f3f7ff;color:#444f5b;font-family:"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}
main{min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 32px 80px;text-align:center;box-sizing:border-box}
.logo{width:56px;height:56px;border-radius:16px;background:#3366cc;color:#fff;display:grid;place-items:center;font-family:"Rhodium Libre",Georgia,serif;font-size:32px;line-height:1}
h1{margin:20px 0 0;font-size:22px;line-height:31px;font-weight:700}
p{margin:6px 0 0;font-size:16px;line-height:24px;color:#6b7682}
</style></head><body><main><div class="logo" aria-hidden="true">L</div><h1>${title}</h1><p>${body}</p></main>
<script>setTimeout(function(){try{window.close()}catch(e){}},${kind === 'done' ? 1200 : 2500})</script></body></html>`
  return new Response(html, {
    status: kind === 'expired' ? 400 : 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      // 코드와 state 가 든 주소가 다른 곳으로 새지 않게
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'",
    },
  })
}
