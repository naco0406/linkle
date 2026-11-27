import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { LogOut } from 'lucide-react'
import { KakaoMark, KakaoSymbol } from '../ui/Login'
import { ADMIN_SLOT, adminApi } from '../game/admin'
import { runIn, useGame } from '../game/store'
import { useLoad } from '../game/useLoad'
import { Card, Cta, TextButton } from '../ui/cards'
import { Segmented } from '../ui/list'
import { Modal, Spinner, Toast } from '../ui/parts'
import { AddTab } from './admin/AddTab'
import { CommunityTab } from './admin/CommunityTab'
import { Failed, Loading, messageOf } from './admin/kit'
import { PlanTab, type PlanFilter } from './admin/PlanTab'
import { TodayTab } from './admin/TodayTab'
import { Game } from './Game'

// 관리자 화면(/admin). 아래 탭이 없는 넓은 화면이다. 비밀번호나 등록한 카카오로 들어오면 서버가 30일짜리 쿠키를 준다(18.13).
// 시안: docs/design/admin-redesign. 탭마다 파일이 screens/admin/ 에 있다.
//   오늘      할 일 줄, 오늘과 내일, 최근 14일 도착률, 남은 문제
//   일정      남은 문제를 나갈 날짜에 펼치고, 하나씩 훑어본다(괜찮아요 / 빼기)
//   커뮤니티  링클이 낸 문제를 비교하고 숨기거나 다시 보인다
//   문제 넣기 출발과 도착을 골라 직접 풀어 보고, 그 길을 정답으로 넣는다

type Tab = 'today' | 'plan' | 'community' | 'add'
const TABS: Tab[] = ['today', 'plan', 'community', 'add']
/** 예전 주소(#overview, #queue)도 열리게 */
const tabOf = (hash: string): Tab => (hash === 'overview' ? 'today' : hash === 'queue' ? 'plan' : TABS.includes(hash as Tab) ? (hash as Tab) : 'today')

export function Admin() {
  const [state, setState] = useState<'checking' | 'out' | 'in'>('checking')
  useEffect(() => {
    document.title = '링클 관리'
    adminApi
      .me()
      .then(() => setState('in'))
      .catch(() => setState('out'))
  }, [])
  if (state === 'checking') return <Center><Spinner className="h-8 w-8" /></Center>
  if (state === 'out') return <Login onIn={() => setState('in')} />
  return <Console onOut={() => setState('out')} />
}

function Center({ children }: { children: ReactNode }) {
  return <main className="grid min-h-dvh place-items-center px-5">{children}</main>
}

function Logo() {
  return (
    <span className="grid h-9 w-9 flex-none place-items-center rounded-[11px] bg-primary font-['Rhodium_Libre'] text-[20px] leading-none text-white" aria-hidden>
      L
    </span>
  )
}

/** 카카오 로그인에서 돌아왔을 때 주소에 붙는 결과(?kakao=). 한 번 읽고 주소에서 지운다 */
function kakaoResult(): string | null {
  const v = new URLSearchParams(location.search).get('kakao')
  if (v) history.replaceState(null, '', location.pathname + location.hash)
  return v
}
const KAKAO_MESSAGES: Record<string, string> = {
  denied: '이 카카오 계정은 관리자로 등록되지 않았어요. 비밀번호로 들어와 등록해 주세요',
  cancelled: '카카오 로그인을 그만뒀어요',
  expired: '로그인 시간이 지났어요. 다시 해 주세요',
  failed: '카카오로 들어오지 못했어요. 다시 해 주세요',
  unavailable: '관리자 비밀번호가 설정되지 않아 들어올 수 없어요',
}
const kakaoAt = typeof location === 'undefined' ? null : kakaoResult()

function Login({ onIn }: { onIn: () => void }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(kakaoAt ? (KAKAO_MESSAGES[kakaoAt] ?? null) : null)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!password || busy) return
    setBusy(true)
    setError(null)
    try {
      await adminApi.login(password)
      onIn()
    } catch (err) {
      setError(messageOf(err))
      setBusy(false)
    }
  }
  return (
    <Center>
      <form onSubmit={submit} className="w-full max-w-[380px]">
        <Card lift>
          <div className="flex items-center gap-2.5">
            <Logo />
            <h1 className="text-[20px] font-bold leading-7 text-ink">링클 관리</h1>
          </div>
          <label htmlFor="admin-password" className="mb-1.5 mt-5 block text-[13px] font-semibold leading-5 text-ink-2">
            비밀번호
          </label>
          <input
            id="admin-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={e => setPassword(e.target.value)}
            className="h-12 w-full rounded-xl border border-line bg-white px-4 text-[16px] text-ink outline-none focus:border-primary"
          />
          <p className="mt-2 min-h-5 text-[13px] leading-5 text-[#c0392b]" role="alert">
            {error}
          </p>
          <Cta type="submit" disabled={busy || !password} className="mt-2">
            {busy ? <Spinner className="h-6 w-6 text-white" /> : '들어가기'}
          </Cta>
          <div className="my-4 flex items-center gap-3 text-[13px] text-ink-2" aria-hidden>
            <span className="h-px flex-1 bg-line" />
            또는
            <span className="h-px flex-1 bg-line" />
          </div>
          {/* 카카오 디자인 가이드: 바탕 #FEE500, 심볼 #000, 글자 #000 85%, 모서리 12 */}
          <a
            href="/api/admin/kakao/login"
            className="press flex h-[52px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#fee500] text-[16px] font-semibold text-black/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <KakaoSymbol />
            카카오 로그인
          </a>
          <p className="mt-2 text-center text-[13px] leading-5 text-ink-2">등록한 카카오 계정만 들어올 수 있어요</p>
        </Card>
      </form>
    </Center>
  )
}

function Console({ onOut }: { onOut: () => void }) {
  const [tab, setTabState] = useState<Tab>(() => tabOf(location.hash.slice(1)))
  const setTab = (t: Tab) => {
    if (t !== 'plan') setPick(null)
    setTabState(t)
  }
  const [filter, setFilter] = useState<PlanFilter>('all')
  // 오늘 탭에서 날짜를 눌러 일정 탭으로 넘어올 때 열어 둘 줄
  const [pick, setPick] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(
    kakaoAt === 'linked' ? '이 카카오로도 들어올 수 있어요' : kakaoAt === 'in' ? null : kakaoAt ? (KAKAO_MESSAGES[kakaoAt] ?? null) : null,
  )
  const [kakaoOpen, setKakaoOpen] = useState(false)
  const clearToast = useCallback(() => setToast(null), [])
  const practice = useGame(s => runIn(s, ADMIN_SLOT))
  // 오늘과 일정이 같은 값을 쓰므로 여기서 한 번 받는다
  const overview = useLoad('admin:overview', adminApi.overview)
  const queue = useLoad('admin:queue', adminApi.queue)
  const reloadAll = useCallback(() => {
    overview.reload()
    queue.reload()
  }, [overview.reload, queue.reload])
  useEffect(() => {
    history.replaceState(null, '', `#${tab}`)
  }, [tab])

  // 직접 풀어 보는 중에는 게임 화면이 화면을 다 쓴다
  if (practice?.phase === 'playing') return <Game run={practice} slot={ADMIN_SLOT} onQuit={() => useGame.getState().drop(ADMIN_SLOT)} />

  const logout = async () => {
    await adminApi.logout().catch(() => {})
    onOut()
  }
  const unreviewed = overview.data?.queue.reduce((n, q) => n + (q.unreviewed ?? 0), 0) ?? 0
  const options: [Tab, ReactNode][] = [
    ['today', '오늘'],
    [
      'plan',
      <span key="plan" className="inline-flex items-center gap-1.5">
        일정{unreviewed > 0 && <span className="text-[13px] tabular-nums opacity-80">{unreviewed}</span>}
      </span>,
    ],
    ['community', '커뮤니티'],
    ['add', '문제 넣기'],
  ]
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pb-16 min-[360px]:px-5 sm:px-6">
      {/* 머리와 탭은 위에 붙어 있어 긴 목록을 내려도 다른 탭으로 바로 간다 */}
      <div className="sticky top-0 z-20 -mx-4 bg-secondary px-4 pt-[max(env(safe-area-inset-top),8px)] min-[360px]:-mx-5 min-[360px]:px-5 sm:-mx-6 sm:px-6">
        <header className="flex h-14 items-center gap-2.5">
          <Logo />
          <h1 className="flex-1 text-[19px] font-bold text-ink">링클 관리</h1>
          <TextButton onClick={() => setKakaoOpen(true)} className="h-10 text-[15px] text-ink-2!">
            <KakaoMark size={18} />
            <span className="max-sm:sr-only">카카오</span>
          </TextButton>
          <TextButton onClick={logout} className="-mr-2 h-10 text-[15px] text-ink-2!">
            <LogOut className="h-[18px] w-[18px]" aria-hidden />
            <span className="max-sm:sr-only">나가기</span>
          </TextButton>
        </header>
        <div className="pt-1 sm:max-w-[520px]">
          <Segmented label="관리 화면" value={tab} options={options} onChange={setTab} />
        </div>
      </div>
      <div className="pt-3">
        {tab === 'today' &&
          (overview.data ? (
            <TodayTab overview={overview.data} queue={queue.data} notify={setToast} reload={reloadAll} onReview={() => (setFilter('unreviewed'), setPick(null), setTab('plan'))}
              onOpenDay={id => (setFilter('past'), setPick(id === null ? null : `p${id}`), setTab('plan'))}
            />
          ) : overview.error ? (
            <Failed onRetry={overview.reload} />
          ) : (
            <Loading />
          ))}
        {tab === 'plan' &&
          (queue.data ? <PlanTab data={queue.data} filter={filter} onFilter={setFilter} pick={pick} notify={setToast} reload={reloadAll} /> : queue.error ? <Failed onRetry={queue.reload} /> : <Loading />)}
        {tab === 'community' && <CommunityTab notify={setToast} />}
        {tab === 'add' && <AddTab queue={queue.data} notify={setToast} />}
      </div>
      {toast && <Toast message={toast} onDone={clearToast} />}
      {kakaoOpen && <KakaoSettings onClose={() => setKakaoOpen(false)} notify={setToast} />}
    </main>
  )
}

/**
 * 카카오로 들어가기 설정. 허브는 이메일을 주지 않으므로, 지금 들어온 관리자가 카카오로 한 번 로그인해
 * 그 계정(링클 전용 번호)을 등록한다. 등록은 이 브라우저에서 시작하고 같은 창으로 돌아온다
 */
function KakaoSettings({ onClose, notify }: { onClose: () => void; notify: (m: string) => void }) {
  const list = useLoad('admin:kakao', adminApi.kakao)
  const clear = async () => {
    try {
      await adminApi.kakaoClear()
      list.reload()
      notify('등록한 카카오를 지웠어요. 비밀번호로는 계속 들어와요')
    } catch {
      notify('지우지 못했어요. 다시 해 주세요')
    }
  }
  const items = list.data?.items ?? []
  return (
    <Modal title="카카오로 들어가기" onClose={onClose}>
      <p className="text-[15px] leading-[23px] text-ink-2">내 카카오 계정을 등록하면 비밀번호 없이 카카오 로그인으로 들어와요. 비밀번호 로그인은 그대로 남아요.</p>
      <p className="mt-3 text-[14px] leading-[21px] text-ink">
        {list.data ? (items.length === 0 ? '아직 등록한 카카오가 없어요.' : `등록한 카카오 ${items.length}개 · ${new Date(items[0]!.since).toLocaleDateString('ko-KR')}부터`) : '불러오는 중이에요…'}
      </p>
      <a
        href="/api/admin/kakao/link"
        className="press mt-4 flex h-[52px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#fee500] text-[16px] font-semibold text-black/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <KakaoSymbol />
        카카오 로그인
      </a>
      <p className="mt-2 text-center text-[13px] leading-5 text-ink-2">로그인한 카카오 계정을 관리자로 등록해요</p>
      {items.length > 0 && (
        <div className="mt-3 flex justify-center">
          <TextButton onClick={() => void clear()} className="text-[#c0392b]!">
            등록한 카카오 모두 지우기
          </TextButton>
        </div>
      )}
    </Modal>
  )
}
