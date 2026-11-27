import { beforeEach, describe, expect, it } from 'vitest'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { authRoute, effectivePlayer, hasRecords, LoginFailed, sha256, startAdmin, STATE_TTL_MS, verifyIdToken, type AdminPurpose, type Claims, type Hub, type HubConfig } from './auth.ts'
import { finishAdminKakao } from './admin.ts'
import { HttpError } from './http.ts'
import { memoryD1 } from './test-d1.ts'

// 카카오 로그인(설계 문서 18장). 허브의 /token 과 JWKS 는 가짜로 바꾸고, D1 은 실제 마이그레이션을 올린 SQLite 다.

const ISSUER = 'https://auth.test'
const CONFIG: HubConfig = { issuer: ISSUER, clientId: 'linkle-test', clientSecret: 'secret', redirectUri: 'https://linkle.test/api/auth/callback', provider: 'kakao' }
const A = '11111111-1111-4111-8111-111111111111' // 노트북
const B = '22222222-2222-4222-8222-222222222222' // 휴대폰
const C = '33333333-3333-4333-8333-333333333333' // 새 휴대폰
// 2026-11-12 정오(KST)
let clock = Date.parse('2026-11-12T03:00:00Z')

const keys = await generateKeyPair('RS256')
const otherKeys = await generateKeyPair('RS256')
const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }
const jwks = createLocalJWKSet({ keys: [jwk] })

/** 가짜 허브: 코드마다 누가 로그인했는지 기억했다가, PKCE 를 확인하고 ID 토큰을 서명해 준다 */
const codes = new Map<string, { sub: string; idp: string; nonce: string; challenge: string; aud?: string; key?: CryptoKey }>()
const hub: Hub = {
  config: CONFIG,
  async exchange(code, verifier) {
    const c = codes.get(code)
    codes.delete(code)
    if (!c || (await sha256(verifier)) !== c.challenge) throw new LoginFailed('token_400')
    return new SignJWT({ nonce: c.nonce, idp: c.idp })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(ISSUER)
      .setAudience(c.aud ?? CONFIG.clientId)
      .setSubject(c.sub)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(c.key ?? keys.privateKey)
  },
  verify: (token, nonce) => verifyIdToken(token, nonce, CONFIG, jwks),
}

let db: Awaited<ReturnType<typeof memoryD1>>
const env = () => ({ DB: db })

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  const init: RequestInit = { method }
  if (body !== undefined) init.body = JSON.stringify(body)
  const url = new URL(path, 'https://linkle.test')
  try {
    return await authRoute(new Request(url, init), env(), url.pathname, { hub, now: () => clock })
  } catch (e) {
    if (e instanceof HttpError) return new Response(JSON.stringify({ error: e.code }), { status: e.status })
    throw e
  }
}
const read = async (r: Response) => ({ status: r.status, body: (await r.json()) as Record<string, any> })

/** 기기에서 로그인 시작 → (카카오에서 로그인) → 허브가 콜백으로 돌아온다. 콜백 전까지만 하고 기기가 쓸 것을 돌려준다 */
async function begin(playerId: string) {
  const secret = 'S'.repeat(43 - playerId.slice(0, 1).length) + playerId.slice(0, 1)
  const r = await read(await call('POST', '/api/auth/start', { playerId, pollSecretHash: await sha256(secret) }))
  expect(r.status).toBe(200)
  const url = new URL(r.body.url)
  return { state: r.body.state as string, secret, url }
}
async function finishLogin(flow: Awaited<ReturnType<typeof begin>>, sub: string, extra: { iss?: string; error?: string; aud?: string; key?: CryptoKey; nonce?: string } = {}) {
  const code = `code-${Math.random()}`
  codes.set(code, { sub, idp: 'kakao', nonce: extra.nonce ?? flow.url.searchParams.get('nonce')!, challenge: flow.url.searchParams.get('code_challenge')!, aud: extra.aud, key: extra.key })
  const q = new URLSearchParams({ state: flow.state, iss: extra.iss ?? ISSUER, ...(extra.error ? { error: extra.error } : { code }) })
  return call('GET', `/api/auth/callback?${q}`)
}
const poll = async (flow: { state: string; secret: string }) => read(await call('GET', `/api/auth/result?state=${flow.state}&secret=${flow.secret}`))
async function login(playerId: string, sub: string) {
  const flow = await begin(playerId)
  await finishLogin(flow, sub)
  return { flow, result: await poll(flow) }
}

let puzzleId = 0
/** 오늘의 문제 하나와 그날 끝낸 판 */
function solved(playerId: string, date: string, opts: { moves?: number; finishedAt?: number | null; startedAt?: number } = {}) {
  let p = db.raw.prepare('SELECT id FROM puzzles WHERE date = ?').get(date) as { id: number } | undefined
  if (!p) {
    puzzleId++
    db.raw.prepare(`INSERT INTO puzzles (id, kind, number, date, start_id, start_title, end_id, end_title, created_at) VALUES (?, 'daily', ?, ?, 1, 'a', 2, 'b', 0)`).run(puzzleId, puzzleId, date)
    p = { id: puzzleId }
  }
  const started = opts.startedAt ?? Date.parse(`${date}T01:00:00Z`)
  const finished = opts.finishedAt === undefined ? started + 60_000 : opts.finishedAt
  const id = crypto.randomUUID()
  db.raw
    .prepare(`INSERT INTO runs (id, puzzle_id, mode, ranked, player_id, started_at, finished_at, duration_ms, moves) VALUES (?, ?, 'daily', 1, ?, ?, ?, ?, ?)`)
    .run(id, p.id, playerId, started, finished, finished === null ? null : finished - started, finished === null ? null : (opts.moves ?? 4))
  return id
}
const runsOf = (playerId: string) => db.raw.prepare('SELECT id, ranked FROM runs WHERE player_id = ? ORDER BY started_at').all(playerId) as { id: string; ranked: number }[]

beforeEach(async () => {
  db = await memoryD1()
  codes.clear()
  puzzleId = 0
  clock = Date.parse('2026-11-12T03:00:00Z')
})

describe('로그인 시작', () => {
  it('허브의 authorize 주소를 PKCE(S256)와 제공사를 붙여 만든다', async () => {
    const { url } = await begin(A)
    expect(url.origin + url.pathname).toBe(`${ISSUER}/authorize`)
    const q = url.searchParams
    expect(q.get('client_id')).toBe('linkle-test')
    expect(q.get('redirect_uri')).toBe(CONFIG.redirectUri)
    expect(q.get('response_type')).toBe('code')
    expect(q.get('scope')).toBe('openid')
    expect(q.get('code_challenge_method')).toBe('S256')
    expect(q.get('provider')).toBe('kakao')
    expect(q.get('nonce')).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })
  it('비밀의 해시가 아니면 받지 않는다', async () => {
    expect((await call('POST', '/api/auth/start', { playerId: A, pollSecretHash: 'short' })).status).toBe(400)
    expect((await call('POST', '/api/auth/start', { playerId: 'x', pollSecretHash: await sha256('x') })).status).toBe(400)
  })
  it('이미 지키는 중이면 다시 시작하지 않는다', async () => {
    await login(A, 'kakao-1')
    expect((await call('POST', '/api/auth/start', { playerId: A, pollSecretHash: await sha256('y'.repeat(43)) })).status).toBe(409)
  })
})

describe('결과 묻기', () => {
  it('콜백 전에는 waiting, 뒤에는 결과. 비밀이 틀리면 없는 것처럼 답한다', async () => {
    const flow = await begin(A)
    expect((await poll(flow)).body).toEqual({ status: 'waiting' })
    await finishLogin(flow, 'kakao-1')
    expect((await poll(flow)).body).toEqual({ status: 'linked', idp: 'kakao' })
    expect((await poll({ state: flow.state, secret: 'T'.repeat(43) })).status).toBe(404)
    // 한 번 받아도 다시 물을 수 있다(응답을 놓친 기기)
    expect((await poll(flow)).body.status).toBe('linked')
  })
  it('10분이 지나면 없는 것으로 다룬다', async () => {
    const flow = await begin(A)
    clock += STATE_TTL_MS + 1
    expect((await poll(flow)).status).toBe(404)
    const page = await finishLogin(flow, 'kakao-1')
    expect(page.status).toBe(400)
    expect(await page.text()).toContain('로그인 시간이 지났어요')
  })
})

describe('콜백', () => {
  it('처음 보는 카카오는 이 기기에 잇고 "다 됐어요" 한 장을 보인다', async () => {
    const flow = await begin(A)
    const page = await finishLogin(flow, 'kakao-1')
    expect(page.headers.get('content-type')).toContain('text/html')
    expect(page.headers.get('referrer-policy')).toBe('no-referrer')
    expect(await page.text()).toContain('다 됐어요')
    expect((await read(await call('GET', `/api/auth/me?playerId=${A}`))).body.linked).toMatchObject({ idp: 'kakao' })
  })
  it('카카오에서 그만두면 cancelled', async () => {
    const flow = await begin(A)
    expect(await (await finishLogin(flow, 'kakao-1', { error: 'access_denied' })).text()).toContain('로그인을 그만뒀어요')
    expect((await poll(flow)).body).toEqual({ status: 'cancelled' })
  })
  it('다른 곳에서 온 응답(iss), 남의 서명, 다른 aud, 다른 nonce 는 받지 않는다', async () => {
    for (const extra of [{ iss: 'https://evil.test' }, { key: otherKeys.privateKey }, { aud: 'usagi-web' }, { nonce: 'n'.repeat(43) }]) {
      const flow = await begin(A)
      expect(await (await finishLogin(flow, 'kakao-1', extra)).text()).toContain('로그인하지 못했어요')
      expect((await poll(flow)).body.status).toBe('error')
    }
    expect((await read(await call('GET', `/api/auth/me?playerId=${A}`))).body.linked).toBeNull()
  })
  it('두 번 온 콜백은 처음 결과를 보인다', async () => {
    const flow = await begin(A)
    await finishLogin(flow, 'kakao-1')
    // 같은 코드를 다시 쓰면 허브가 거절하지만, 이미 적은 결과가 있으니 그대로 보인다
    const again = await call('GET', `/api/auth/callback?state=${flow.state}&iss=${encodeURIComponent(ISSUER)}&code=used`)
    expect(await again.text()).toContain('다 됐어요')
    expect((await poll(flow)).body.status).toBe('linked')
  })
  it('다른 카카오로 지키는 중인 기기는 거절한다', async () => {
    await login(A, 'kakao-1')
    await login(B, 'kakao-2')
    // A 는 지키는 중이라 시작부터 막히므로, 시작한 뒤에 다른 기기에서 이어진 경우를 만든다
    const flow = await begin(C)
    await login(C, 'kakao-3')
    await finishLogin(flow, 'kakao-2')
    expect((await poll(flow)).body).toEqual({ status: 'error', reason: 'linked_elsewhere' })
  })
})

describe('다른 기기에서 불러오기와 합치기 (18.3 · 18.4)', () => {
  it('새 기기에 기록이 없으면 묻지 않고 카카오 쪽으로 갈아 끼운다', async () => {
    solved(A, '2026-11-11')
    await login(A, 'kakao-1')
    const { result } = await login(C, 'kakao-1')
    expect(result.body).toMatchObject({ status: 'restored', idp: 'kakao', player: { id: A } })
    // 새 기기의 시작만 한 판도 함께 옮겨지고, 새 기기의 id 는 A 를 가리킨다
    expect(await effectivePlayer(db, C)).toBe(A)
    expect((await read(await call('GET', `/api/me/records?playerId=${A}`))).body.daily).toEqual([{ date: '2026-11-11', moves: 4, ms: 60_000 }])
  })
  it('양쪽 다 기록이 있으면 숫자를 보여 주고 묻는다', async () => {
    // 휴대폰(B, 카카오): 10일, 12일. 노트북(A): 9일, 11일 → 합치면 9~12일 4일 연속
    solved(B, '2026-11-10')
    solved(B, '2026-11-12')
    await login(B, 'kakao-1')
    solved(A, '2026-11-09')
    solved(A, '2026-11-11')
    const { flow, result } = await login(A, 'kakao-1')
    expect(result.body.status).toBe('merge')
    expect(result.body.target).toBeUndefined()
    expect(result.body.here).toMatchObject({ days: 2, streak: 1 }) // 어제(11일)까지 이어 왔다
    expect(result.body.kakao).toMatchObject({ days: 2, streak: 1 })
    expect(result.body.merged).toMatchObject({ days: 4, streak: 4, name: result.body.kakao.name })
    // 고르기 전에는 아무것도 바뀌지 않는다
    expect(runsOf(A)).toHaveLength(2)

    const merged = await read(await call('POST', '/api/auth/merge', { state: flow.state, secret: flow.secret, choice: 'merge' }))
    expect(merged.body).toMatchObject({ status: 'merged', player: { id: B } })
    expect(runsOf(A)).toHaveLength(0)
    expect(runsOf(B)).toHaveLength(4)
    expect(await effectivePlayer(db, A)).toBe(B)
    expect(await hasRecords(db, A)).toBe(false)
    // 같은 답이 두 번 와도 처음 결과
    expect((await read(await call('POST', '/api/auth/merge', { state: flow.state, secret: flow.secret, choice: 'switch' }))).body.status).toBe('merged')
    expect((await poll(flow)).body.status).toBe('merged')
  })
  it('같은 날을 두 기기에서 풀었으면 먼저 끝낸 판만 순위에 남긴다', async () => {
    const early = solved(A, '2026-11-11', { startedAt: Date.parse('2026-11-11T01:00:00Z'), finishedAt: Date.parse('2026-11-11T01:02:00Z') })
    const late = solved(B, '2026-11-11', { startedAt: Date.parse('2026-11-10T23:00:00Z'), finishedAt: Date.parse('2026-11-11T05:00:00Z') })
    const unfinished = solved(B, '2026-11-10', { finishedAt: null })
    const done = solved(A, '2026-11-10')
    await login(B, 'kakao-1')
    const { flow } = await login(A, 'kakao-1')
    await call('POST', '/api/auth/merge', { state: flow.state, secret: flow.secret, choice: 'merge' })
    const ranked = Object.fromEntries(runsOf(B).map(r => [r.id, r.ranked]))
    expect(ranked).toEqual({ [early]: 1, [late]: 0, [unfinished]: 0, [done]: 1 })
  })
  it('합치지 않고 들어가면 이 기기의 플레이어는 그대로 둔다', async () => {
    solved(B, '2026-11-10')
    await login(B, 'kakao-1')
    solved(A, '2026-11-11')
    const { flow } = await login(A, 'kakao-1')
    const r = await read(await call('POST', '/api/auth/merge', { state: flow.state, secret: flow.secret, choice: 'switch' }))
    expect(r.body).toMatchObject({ status: 'switched', player: { id: B } })
    expect(runsOf(A)).toHaveLength(1)
    expect(await effectivePlayer(db, A)).toBe(A)
  })
  it('묻는 사이 카카오 쪽이 연결을 끊었으면 다시 로그인하게 한다', async () => {
    solved(B, '2026-11-10')
    await login(B, 'kakao-1')
    solved(A, '2026-11-11')
    const { flow } = await login(A, 'kakao-1')
    expect((await call('DELETE', '/api/auth/identity', { playerId: B })).status).toBe(204)
    expect((await call('POST', '/api/auth/merge', { state: flow.state, secret: flow.secret, choice: 'merge' })).status).toBe(409)
    expect(runsOf(A)).toHaveLength(1)
  })
  it('합친 쪽에 다시 합쳐도 사슬이 생기지 않는다', async () => {
    await login(B, 'kakao-1')
    await login(A, 'kakao-1') // A → B (기록 없음)
    await call('DELETE', '/api/auth/identity', { playerId: B })
    await login(C, 'kakao-2')
    solved(B, '2026-11-10')
    // B 가 새 로그인으로 C 에 합쳐지면 A 도 C 를 가리킨다
    await call('DELETE', '/api/auth/identity', { playerId: C })
    await login(C, 'kakao-3')
    const flow = await begin(B)
    await finishLogin(flow, 'kakao-3')
    await call('POST', '/api/auth/merge', { state: flow.state, secret: flow.secret, choice: 'merge' })
    expect(await effectivePlayer(db, A)).toBe(C)
    expect(await effectivePlayer(db, B)).toBe(C)
  })
})

describe('연결 끊기', () => {
  it('연결 정보만 지우고 기록은 남긴다', async () => {
    solved(A, '2026-11-11')
    await login(A, 'kakao-1')
    expect((await call('DELETE', '/api/auth/identity', { playerId: A })).status).toBe(204)
    expect((await read(await call('GET', `/api/auth/me?playerId=${A}`))).body.linked).toBeNull()
    expect(runsOf(A)).toHaveLength(1)
    // 끊은 뒤 같은 카카오로 다른 기기에서 들어오면 처음 보는 로그인이다
    expect((await login(C, 'kakao-1')).result.body.status).toBe('linked')
  })
})

describe('기록', () => {
  it('오늘의 문제를 그날 끝낸 판만 돌려준다', async () => {
    solved(A, '2026-11-10', { moves: 5 })
    solved(A, '2026-11-11', { finishedAt: null })
    expect((await read(await call('GET', `/api/me/records?playerId=${A}`))).body.daily).toEqual([{ date: '2026-11-10', moves: 5, ms: 60_000 }])
    expect((await call('GET', '/api/me/records?playerId=bad')).status).toBe(400)
  })
})

describe('관리자 화면에 카카오로 들어가기 (18.13)', () => {
  const adminEnv = () => ({ DB: db, ADMIN_TOKEN: 't'.repeat(40), ADMIN_PASSWORD: 'pw' })
  const finish = (purpose: AdminPurpose, iss: string, claims: Claims) => finishAdminKakao(adminEnv(), purpose, iss, claims)

  /** 관리자 로그인을 시작하고 허브에서 돌아온다. cookie 를 false 로 주면 다른 브라우저에서 돌아온 것이다 */
  async function adminFlow(purpose: AdminPurpose, sub: string, { cookie = true } = {}) {
    const start = await startAdmin(adminEnv(), purpose, { hub, now: clock })
    expect(start.status).toBe(302)
    const url = new URL(start.headers.get('location')!)
    const bind = /linkle_auth_bind=([^;]+)/.exec(start.headers.get('set-cookie') ?? '')![1]!
    const code = `code-${Math.random()}`
    codes.set(code, { sub, idp: 'kakao', nonce: url.searchParams.get('nonce')!, challenge: url.searchParams.get('code_challenge')! })
    const q = new URLSearchParams({ state: url.searchParams.get('state')!, iss: ISSUER, code })
    const req = new Request(`https://linkle.test/api/auth/callback?${q}`, { headers: cookie ? { cookie: `other=1; linkle_auth_bind=${bind}` } : {} })
    const res = await authRoute(req, { DB: db }, '/api/auth/callback', { hub, now: () => clock, admin: finish })
    return { res, again: () => authRoute(req, { DB: db }, '/api/auth/callback', { hub, now: () => clock, admin: finish }) }
  }
  const where = (r: Response) => r.headers.get('location')
  const session = (r: Response) => r.headers.getSetCookie().some(c => c.startsWith('linkle_admin=') && !c.includes('Max-Age=0'))

  it('등록하지 않은 카카오는 들어오지 못한다', async () => {
    const { res } = await adminFlow('admin-login', 'kakao-me')
    expect(where(res)).toBe('/admin?kakao=denied')
    expect(session(res)).toBe(false)
  })
  it('등록하면 그 카카오로 들어온다. 다른 카카오는 여전히 못 들어온다', async () => {
    const linked = await adminFlow('admin-link', 'kakao-me')
    expect(where(linked.res)).toBe('/admin?kakao=linked')
    const login = await adminFlow('admin-login', 'kakao-me')
    expect(where(login.res)).toBe('/admin?kakao=in')
    expect(session(login.res)).toBe(true)
    expect(where((await adminFlow('admin-login', 'kakao-other')).res)).toBe('/admin?kakao=denied')
  })
  it('시작한 브라우저가 아닌 곳에서 돌아오면 받지 않는다', async () => {
    await adminFlow('admin-link', 'kakao-me')
    const { res } = await adminFlow('admin-login', 'kakao-me', { cookie: false })
    expect(where(res)).toBe('/admin?kakao=failed')
    expect(session(res)).toBe(false)
  })
  it('한 번 쓴 요청은 다시 쓸 수 없다', async () => {
    await adminFlow('admin-link', 'kakao-me')
    const { res, again } = await adminFlow('admin-login', 'kakao-me')
    expect(where(res)).toBe('/admin?kakao=in')
    expect(where(await again())).toBe('/admin?kakao=expired')
  })
  it('기록 지키기 로그인과 섞이지 않는다', async () => {
    await adminFlow('admin-link', 'kakao-me')
    expect((await read(await call('GET', `/api/auth/me?playerId=${A}`))).body.linked).toBeNull()
  })
})
