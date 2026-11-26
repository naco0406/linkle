import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { BookOpen, ChevronLeft, ChevronRight, LogOut, RefreshCw, Share, Shield, Smartphone, SquarePlus, Unlink } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { addMonths, animalOf, averageMoves, bestsOf, formatClock, formatDurationShort, kstDate, monthGrid, streakOn, type Stats } from '@linkle/core'
import { renamePlayer } from '../game/api'
import { leave, refresh, unlink, useAuth } from '../game/auth'
import { rerollSalt, useMyName } from '../game/player'
import { useInstall } from '../game/pwa'
import { useStats } from '../game/stats'
import { now, useGame } from '../game/store'
import { Card, Cta, formatDateKo, StatTile, TextButton } from '../ui/cards'
import { KakaoMark, LoginCard } from '../ui/Login'
import { Sheet } from '../ui/parts'
import { Flame, streakLine } from '../ui/Streak'
import { Distribution } from './Yesterday'

/**
 * 내 페이지 (/me). 네 탭 머리의 "나" 단추로 들어온다(설계 문서 18.6, 시안 docs/design/login).
 *   머리: 내 동물 원, 이름(순위표 · 도전장 · 같이 달리기에 보이는 이름), 지금 상태, 이름 다시 뽑기
 *   연속 기록과 달력: 푼 날을 파랑으로, 이어진 날은 옅은 띠로 잇는다. 푼 날을 누르면 그날의 결과가 보인다
 *   숫자: 푼 날, 최고 연속, 평균 이동, 가장 적은 이동, 가장 빠른 도착
 *   이동 횟수 분포
 *   로그인 카드(지키기 전): 기록이 있으면 "지켜 둘까요", 없으면 "불러올까요"(18.6)
 *   카카오 연결(지키는 중): 언제부터, 이 기기에서 나가기, 연결 끊기
 *   링클 목록: 홈 화면에 추가, 처리방침, 출처와 라이선스
 * 기록은 오늘의 문제만 센다. 랭킹이나 다른 사람과의 비교는 두지 않는다(설계 문서 8장과 같은 이유).
 */
export function Me() {
  const stats = useStats(s => s.stats)
  const today = useGame(s => s.today?.date) ?? kstDate(now())
  const empty = stats.played === 0
  const linked = useAuth(s => s.linked)
  // 다른 기기에서 끊었거나 이 기기가 이미 합쳐졌을 수 있다. 열 때마다 서버와 맞춘다
  useEffect(() => void refresh(), [])

  return (
    <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col px-4 min-[360px]:px-5 pb-6 pt-[env(safe-area-inset-top)]">
      <header className="flex h-14 items-center">
        <Back />
      </header>
      <Identity linked={Boolean(linked)} empty={empty} />

      <div className="flex flex-col gap-3">
        {!linked && <LoginCard played={stats.played} />}
        {empty ? <Empty quiet={!linked} /> : <Records stats={stats} today={today} />}
      </div>
      {linked && <KakaoList since={linked.since} />}
      <LinkleList />
    </main>
  )
}

/** 뒤로. 어느 탭에서든 들어오므로 온 곳으로 돌아간다. 주소로 바로 열었으면 홈으로 */
function Back() {
  const navigate = useNavigate()
  // react-router가 history.state.idx에 이 앱 안에서 몇 번째 화면인지 적는다. 0이면 이 앱의 첫 화면이다
  const inApp = typeof window !== 'undefined' && ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0
  return (
    <button onClick={() => (inApp ? navigate(-1) : navigate('/'))} className="press -ml-2 flex h-10 items-center gap-0.5 rounded-full pl-1 pr-3 text-[15px] font-medium text-ink">
      <ChevronLeft className="h-5 w-5" aria-hidden />
      {inApp ? '뒤로' : '홈'}
    </button>
  )
}

/** 머리: 내 동물 원과 이름이 화면 제목이다. 그 아래 한 줄이 지금 상태, 오른쪽이 이름 다시 뽑기 */
function Identity({ linked, empty }: { linked: boolean; empty: boolean }) {
  const name = useMyName()
  const [busy, setBusy] = useState(false)
  const reroll = () => {
    if (busy) return
    setBusy(true)
    const salt = rerollSalt()
    // 서버의 이름(순위표 · 도전장)은 따로 알린다. 실패해도 이 기기의 이름은 바뀐다. 판을 새로 시작할 때 다시 맞춘다
    void renamePlayer(salt)
      .catch(() => {})
      .finally(() => setBusy(false))
  }
  return (
    <section className="flex items-center gap-3.5 pb-5 pt-1" aria-label="나">
      <span aria-hidden className="grid h-[60px] w-[60px] flex-none place-items-center rounded-full bg-white text-[24px] font-bold text-primary">
        {animalOf(name)}
      </span>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[22px] font-bold leading-[30px] text-ink">{name}</h1>
        {linked ? (
          <p className="mt-0.5 flex items-center gap-1.5 text-[14px] font-semibold leading-5 text-primary">
            <KakaoMark />
            카카오로 지키는 중이에요
          </p>
        ) : (
          <p className="mt-0.5 flex items-center gap-1.5 text-[14px] leading-5 text-ink-2">
            {!empty && <Smartphone className="h-4 w-4 flex-none" strokeWidth={1.75} aria-hidden />}
            {empty ? '아직 푼 문제가 없어요' : '기록이 이 기기에만 있어요'}
          </p>
        )}
      </div>
      <button
        onClick={reroll}
        disabled={busy}
        aria-label="이름 다시 뽑기"
        className="press mt-[3px] flex h-8 flex-none items-center gap-1 self-start rounded-full bg-white px-3 text-[13px] font-semibold text-ink-2 disabled:opacity-60"
      >
        <RefreshCw className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
        이름
      </button>
    </section>
  )
}

/** 아직 푼 문제가 없을 때. 위에 카카오 단추가 있으면(quiet) 주 단추를 두 번째 단추 모양으로 낮춘다 */
function Empty({ quiet }: { quiet: boolean }) {
  return (
    <Card lift={!quiet} aria-label="내 기록">
      <div className="flex items-center gap-4">
        <span className="grid h-16 w-16 flex-none place-items-center rounded-full bg-[#f1f4f8]">
          <Flame size={36} lit={false} />
        </span>
        <div className="min-w-0">
          <p className="text-[18px] font-bold leading-[26px] text-ink">아직 기록이 없어요</p>
          <p className="text-[15px] leading-[22px] text-ink-2">오늘의 링클을 풀면 연속 기록과 이동 횟수가 여기에 쌓여요.</p>
        </div>
      </div>
      <Link to="/" className={`press mt-5 flex h-14 w-full items-center justify-center rounded-full text-[17px] font-semibold ${quiet ? 'bg-secondary text-primary' : 'bg-primary text-white'}`}>
        오늘의 링클 풀기
      </Link>
    </Card>
  )
}

function Records({ stats, today }: { stats: Stats; today: string }) {
  const s = streakOn(stats, today)
  const avg = averageMoves(stats)
  const bests = useMemo(() => bestsOf(stats), [stats])
  const last = stats.lastDate ? stats.recent[stats.lastDate] : undefined

  return (
    <>
      <Card lift aria-label="연속 기록">
        <div className="flex items-center gap-4">
          <span className={`grid h-16 w-16 flex-none place-items-center rounded-full ${s.doneToday ? 'bg-flame-soft' : 'bg-[#f1f4f8]'}`}>
            <Flame size={36} lit={s.doneToday} live />
          </span>
          <div className="min-w-0">
            <p className="text-[26px] font-bold leading-[34px] text-ink">
              <span className={`tabular-nums ${s.doneToday ? 'text-flame' : ''}`}>{s.count}</span>일 연속
            </p>
            <p className="text-[15px] leading-[22px] text-ink-2">{streakLine(s.count, s.doneToday, s.atRisk)}</p>
          </div>
        </div>
        <Calendar stats={stats} today={today} />
      </Card>

      <dl className="grid grid-cols-3 gap-2">
        <StatTile label="푼 날" value={stats.played.toLocaleString('ko-KR')} unit="일" />
        <StatTile label="최고 연속" value={stats.maxStreak} unit="일" />
        <StatTile label="평균 이동" value={avg === null ? null : avg.toFixed(1)} unit="번" />
      </dl>
      <dl className="grid grid-cols-2 gap-2">
        <StatTile label="가장 적은 이동" value={bests.fewest?.moves ?? null} unit="번" />
        <StatTile label="가장 빠른 도착" value={bests.fastest ? formatClock(bests.fastest.ms) : null} />
      </dl>

      <Distribution counts={stats.moves} mine={last?.moves ?? null} total={stats.played} unit="일" note="파란 칸이 가장 최근에 푼 날의 이동 횟수예요." />
    </>
  )
}

const WEEK_HEAD = ['일', '월', '화', '수', '목', '금', '토']

/**
 * 한 달 달력. 푼 날은 파란 원, 이어서 푼 날끼리는 옅은 띠로 잇는다(같은 줄 안에서만).
 * 볼 수 있는 달은 처음 푼 달부터 이번 달까지다.
 */
function Calendar({ stats, today }: { stats: Stats; today: string }) {
  const done = useMemo(() => new Set(stats.days), [stats.days])
  const thisMonth = today.slice(0, 7)
  const firstMonth = [...stats.days].sort()[0]?.slice(0, 7) ?? thisMonth
  const [month, setMonth] = useState(thisMonth)
  const [picked, setPicked] = useState<string | null>(stats.lastDate)
  const cells = monthGrid(month)
  const [y, m] = month.split('-').map(Number) as [number, number]
  const solvedHere = cells.filter(d => d && done.has(d)).length
  const pick = picked && picked.startsWith(month) && done.has(picked) ? picked : null
  const result = pick ? stats.recent[pick] : undefined

  return (
    <section className="mt-5 border-t border-[#eef1f5] pt-4" aria-label="달력">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[17px] font-bold leading-[25px] text-ink">
          {y}년 {m}월
        </h2>
        <div className="-mr-2 flex">
          <MonthButton label="이전 달" disabled={month <= firstMonth} onClick={() => setMonth(addMonths(month, -1))}>
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </MonthButton>
          <MonthButton label="다음 달" disabled={month >= thisMonth} onClick={() => setMonth(addMonths(month, 1))}>
            <ChevronRight className="h-5 w-5" aria-hidden />
          </MonthButton>
        </div>
      </div>

      <div className="grid grid-cols-7 text-center text-[12px] font-medium leading-6 text-ink-2" aria-hidden>
        {WEEK_HEAD.map(w => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <ol className="grid grid-cols-7 gap-y-1">
        {cells.map((d, i) => {
          if (!d) return <li key={`pad-${i}`} aria-hidden />
          const solved = done.has(d)
          const col = i % 7
          // 띠: 앞날도 풀었으면 왼쪽 반, 다음 날도 풀었으면 오른쪽 반. 줄 끝에서는 끊는다
          const joinL = solved && col > 0 && done.has(prevDay(d))
          const joinR = solved && col < 6 && done.has(nextDay(d))
          const isToday = d === today
          const future = d > today
          const day = Number(d.slice(8))
          const label = `${m}월 ${day}일${isToday ? ' 오늘' : ''}${solved ? ', 풀었어요' : ''}`
          return (
            <li key={d} className="relative flex h-10 items-center justify-center">
              {joinL && <i className="absolute inset-y-[3px] left-0 right-1/2 bg-flame-soft" aria-hidden />}
              {joinR && <i className="absolute inset-y-[3px] left-1/2 right-0 bg-flame-soft" aria-hidden />}
              {solved ? (
                <button
                  onClick={() => setPicked(d)}
                  aria-label={label}
                  aria-pressed={pick === d}
                  className={`press relative grid h-[34px] w-[34px] place-items-center rounded-full bg-primary text-[14px] font-semibold tabular-nums text-white ${pick === d ? 'ring-2 ring-primary ring-offset-2' : ''}`}
                >
                  {day}
                </button>
              ) : (
                <span
                  aria-label={label}
                  className={`relative grid h-[34px] w-[34px] place-items-center rounded-full text-[14px] tabular-nums ${
                    isToday ? 'font-semibold text-primary shadow-[inset_0_0_0_1.5px_var(--color-primary)]' : future ? 'text-[#c5ccd6]' : 'text-ink-2'
                  }`}
                >
                  {day}
                </span>
              )}
            </li>
          )
        })}
      </ol>

      <p className="mt-3 min-h-[44px] rounded-xl bg-secondary px-4 py-2.5 text-center text-[14px] leading-[22px] text-ink" aria-live="polite">
        {pick ? (
          <>
            <b className="font-semibold">{formatDateKo(pick)}</b>
            {result ? (
              <>
                {'에 '}
                <b className="font-semibold tabular-nums text-primary">{result.moves}번</b>, <b className="font-semibold tabular-nums text-primary">{formatDurationShort(result.ms)}</b> 만에 도착했어요
              </>
            ) : (
              '에 풀었어요'
            )}
          </>
        ) : solvedHere > 0 ? (
          `${m}월에는 ${solvedHere}일 풀었어요. 날짜를 누르면 그날의 기록이 보여요`
        ) : (
          '이 달에는 푼 날이 없어요'
        )}
      </p>
    </section>
  )
}

function MonthButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} disabled={disabled} aria-label={label} className="press grid h-9 w-9 place-items-center rounded-full text-ink disabled:text-[#c5ccd6]">
      {children}
    </button>
  )
}

const prevDay = (d: string) => shift(d, -1)
const nextDay = (d: string) => shift(d, 1)
function shift(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}

/** 맨 아래 링클 목록: 홈 화면에 추가(할 수 있을 때만), 출처와 라이선스 */
function LinkleList() {
  const { mode, install } = useInstall()
  const [howTo, setHowTo] = useState(false)
  const canInstall = mode === 'prompt' || mode === 'ios'
  return (
    <section className="mt-5" aria-label="링클">
      <h2 className="mb-2 px-1 text-[14px] font-semibold leading-5 text-ink-2">링클</h2>
      <Card className="!p-0">
        <ul className="py-1">
          {canInstall && (
            <ListItem icon={<SquarePlus className="h-5 w-5" strokeWidth={1.75} aria-hidden />} onClick={() => (mode === 'prompt' ? void install() : setHowTo(true))}>
              홈 화면에 추가
            </ListItem>
          )}
          <ListItem icon={<Shield className="h-5 w-5" strokeWidth={1.75} aria-hidden />} to="/privacy">
            개인정보 처리방침
          </ListItem>
          <ListItem icon={<BookOpen className="h-5 w-5" strokeWidth={1.75} aria-hidden />} to="/about">
            출처와 라이선스
          </ListItem>
        </ul>
      </Card>
      {canInstall && <p className="mt-2 px-1 text-[13px] leading-5 text-ink-2">홈 화면에 두면 앱처럼 바로 열리고, 기록도 더 오래 남아요.</p>}
      {howTo && <IosInstall onClose={() => setHowTo(false)} />}
    </section>
  )
}

/** 맨 아래 "카카오 연결"(지키는 중일 때만): 언제부터, 이 기기에서 나가기, 연결 끊기. 둘 다 확인 시트를 한 번 거친다 */
function KakaoList({ since }: { since: number | null }) {
  const [ask, setAsk] = useState<'leave' | 'unlink' | null>(null)
  return (
    <section className="mt-5" aria-label="카카오 연결">
      <h2 className="mb-2 px-1 text-[14px] font-semibold leading-5 text-ink-2">카카오 연결</h2>
      <Card className="!p-0">
        <ul className="py-1">
          <li className="flex h-[52px] items-center gap-3 px-5 text-[16px] text-ink">
            <KakaoMark size={20} />
            <span className="flex-1">카카오</span>
            {since !== null && <span className="text-[14px] text-ink-2">{formatSince(since)}부터</span>}
          </li>
          <ListItem icon={<LogOut className="h-5 w-5" strokeWidth={1.75} aria-hidden />} onClick={() => setAsk('leave')}>
            이 기기에서 나가기
          </ListItem>
          <ListItem icon={<Unlink className="h-5 w-5" strokeWidth={1.75} aria-hidden />} onClick={() => setAsk('unlink')}>
            연결 끊기
          </ListItem>
        </ul>
      </Card>
      {ask === 'leave' && (
        <Sheet title="이 기기에서 나갈까요?" onClose={() => setAsk(null)}>
          <p className="text-[15px] leading-[23px] text-ink-2">기록은 카카오에 그대로 있어요. 이 기기는 로그인하기 전으로 돌아가고, 다시 카카오로 로그인하면 기록이 돌아와요.</p>
          <p className="mt-2 text-[14px] leading-[21px] text-ink-2">잠깐 쓴 기기라면 나가 두세요.</p>
          <Cta onClick={leave} className="mt-5">
            나가기
          </Cta>
          <div className="mt-1 flex justify-center">
            <TextButton onClick={() => setAsk(null)} className="!text-ink-2">
              그만두기
            </TextButton>
          </div>
        </Sheet>
      )}
      {ask === 'unlink' && (
        <Sheet title="카카오 연결을 끊을까요?" onClose={() => setAsk(null)}>
          <p className="text-[15px] leading-[23px] text-ink-2">끊으면 다른 기기에서 이 기록을 불러올 수 없어요. 이 기기의 기록은 그대로 남아요.</p>
          <p className="mt-2 text-[14px] leading-[21px] text-ink-2">링클이 가진 카카오 연결 정보는 바로 지워요.</p>
          <Cta
            onClick={() => {
              setAsk(null)
              void unlink()
            }}
            className="mt-5 !bg-[#d64541]"
          >
            연결 끊기
          </Cta>
          <div className="mt-1 flex justify-center">
            <TextButton onClick={() => setAsk(null)} className="!text-ink-2">
              그만두기
            </TextButton>
          </div>
        </Sheet>
      )}
    </section>
  )
}

function formatSince(ms: number): string {
  const d = new Date(ms + 9 * 3600_000)
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`
}

function ListItem({ icon, children, to, onClick }: { icon: ReactNode; children: ReactNode; to?: string; onClick?: () => void }) {
  const inner = (
    <>
      <span className="flex-none text-ink-2">{icon}</span>
      <span className="min-w-0 flex-1 truncate text-left">{children}</span>
      <ChevronRight className="h-[18px] w-[18px] flex-none text-[#b3bcc6]" aria-hidden />
    </>
  )
  const cls = 'press flex h-[52px] w-full items-center gap-3 px-5 text-[16px] text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary'
  return (
    <li className="border-t border-[#eef1f5] first:border-t-0">
      {to ? (
        <Link to={to} className={cls}>
          {inner}
        </Link>
      ) : (
        <button onClick={onClick} className={cls}>
          {inner}
        </button>
      )}
    </li>
  )
}

/** 아이폰 사파리는 설치 창을 띄울 수 없어 공유 메뉴에서 추가하는 방법을 알려 준다 */
function IosInstall({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="홈 화면에 추가" onClose={onClose}>
      <p className="text-[15px] leading-[23px] text-ink-2">홈 화면에 두면 앱처럼 바로 열리고, 기록도 더 오래 남아요.</p>
      <ol className="mt-4 grid gap-3 text-[15px] leading-[22px] text-ink">
        <li className="flex items-center gap-3">
          <span className="grid h-9 w-9 flex-none place-items-center rounded-full bg-secondary text-primary">
            <Share className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
          </span>
          사파리의 공유 버튼을 눌러요
        </li>
        <li className="flex items-center gap-3">
          <span className="grid h-9 w-9 flex-none place-items-center rounded-full bg-secondary text-primary">
            <SquarePlus className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
          </span>
          &lsquo;홈 화면에 추가&rsquo;를 골라요
        </li>
      </ol>
      <button onClick={onClose} className="press mt-6 h-14 w-full rounded-full bg-primary text-[17px] font-semibold text-white">
        알겠어요
      </button>
    </Sheet>
  )
}
