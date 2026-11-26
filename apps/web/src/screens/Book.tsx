import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { CalendarDays, Check, ChevronDown, Pencil, UserRound } from 'lucide-react'
import type { Run } from '@linkle/core'
import { getBook, type BookItem, type BookQuery, type BookSource, type CommunitySort, type Level } from '../game/api'
import { useStats } from '../game/stats'
import { useGame } from '../game/store'
import { useLoad } from '../game/useLoad'
import { Card, TextButton } from '../ui/cards'
import { DifficultyChip, ListPage, ListRow } from '../ui/list'
import { LMark, PuzzleMark, puzzleLabel } from '../ui/marks'
import { Notice, Skeleton } from './Yesterday'

/**
 * 문제집(설계 문서 17장). 오늘의 문제 말고 혼자 푸는 문제가 모두 한 목록에 있다:
 * 지난 오늘의 문제, 자동 출제(링클이 낸 문제), 사용자 출제. 출제 방식은 갈래가 아니라 거르기 칩으로 고른다.
 * 거르기는 주소에 남겨 뒤로 가기와 공유에서 그대로 돌아온다. 예전 /archive, /community 주소도 여기로 온다.
 */

const SOURCES: { id: BookSource; label: string; mark: ReactNode }[] = [
  { id: 'past', label: '지난 문제', mark: <CalendarDays className="h-3.5 w-3.5" strokeWidth={2} aria-hidden /> },
  { id: 'auto', label: '자동 출제', mark: null },
  { id: 'user', label: '사용자 출제', mark: <UserRound className="h-3.5 w-3.5" strokeWidth={2} aria-hidden /> },
]
const LEVELS: [Level | '', string][] = [
  ['', '난이도'],
  ['easy', '쉬움'],
  ['normal', '보통'],
  ['hard', '어려움'],
]
const SORTS: [CommunitySort, string][] = [
  ['new', '최신순'],
  ['popular', '인기순'],
  ['hard', '어려운순'],
]

function queryOf(params: URLSearchParams): BookQuery {
  const from = (params.get('from') ?? '').split(',').filter((s): s is BookSource => SOURCES.some(x => x.id === s))
  const level = (['easy', 'normal', 'hard'] as const).find(l => l === params.get('level')) ?? null
  const sort = SORTS.find(([s]) => s === params.get('sort'))?.[0] ?? 'new'
  return { from, level, unsolved: params.get('unsolved') === '1', sort }
}

export function Book() {
  const [params, setParams] = useSearchParams()
  const q = useMemo(() => queryOf(params), [params])
  const key = `${q.from.join(',')}|${q.level}|${q.unsolved}|${q.sort}`
  const [pages, setPages] = useState<{ key: string; offsets: number[] }>({ key, offsets: [0] })
  const offsets = pages.key === key ? pages.offsets : [0]

  const set = (next: Partial<BookQuery>) => {
    const n = { ...q, ...next }
    const p = new URLSearchParams()
    if (n.from.length) p.set('from', n.from.join(','))
    if (n.level) p.set('level', n.level)
    if (n.unsolved) p.set('unsolved', '1')
    if (n.sort !== 'new') p.set('sort', n.sort)
    setParams(p, { replace: true })
  }
  const toggle = (id: BookSource) => set({ from: q.from.includes(id) ? q.from.filter(x => x !== id) : SOURCES.map(x => x.id).filter(x => x === id || q.from.includes(x)) })
  const filtered = q.from.length > 0 || q.level !== null || q.unsolved

  return (
    <ListPage title="문제집" desc="연속 기록에 들지 않는 문제들이에요.">
      <div role="group" aria-label="출제 방식" className="mb-2 flex flex-wrap gap-1.5">
        {SOURCES.map(s => {
          const on = q.from.includes(s.id)
          return (
            <button
              key={s.id}
              aria-pressed={on}
              onClick={() => toggle(s.id)}
              className={`press inline-flex h-[34px] items-center gap-1.5 rounded-full pl-1.5 pr-3 text-[14px] font-semibold ${on ? 'bg-primary text-white' : 'bg-white text-ink shadow-[inset_0_0_0_1px_#dbe8f9]'}`}
            >
              {s.id === 'auto' ? (
                on ? <span className="grid h-[22px] w-[22px] place-items-center rounded-[7px] bg-white font-brand text-[15px] leading-none text-primary">L</span> : <LMark size={22} />
              ) : (
                <span className={`grid h-[22px] w-[22px] place-items-center ${s.id === 'user' ? 'rounded-full' : 'rounded-[7px]'} ${on ? 'bg-white/20 text-white' : 'bg-secondary text-primary'}`}>
                  {s.mark}
                </span>
              )}
              {s.label}
            </button>
          )
        })}
      </div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <button aria-pressed={q.unsolved} onClick={() => set({ unsolved: !q.unsolved })} className="press -ml-1 inline-flex h-9 items-center gap-1.5 rounded-full px-1 text-[13px] font-semibold text-ink">
          <span className={`grid h-[18px] w-[18px] place-items-center rounded-[5px] ${q.unsolved ? 'bg-primary text-white' : 'bg-white shadow-[inset_0_0_0_1.5px_#b8c9e6]'}`}>
            {q.unsolved && <Check className="h-3 w-3" strokeWidth={3} aria-hidden />}
          </span>
          안 푼 것만
        </button>
        <span className="flex gap-1.5">
          <Pick label="난이도" value={q.level ?? ''} options={LEVELS} on={q.level !== null} onChange={v => set({ level: v || null })} />
          <Pick label="정렬" value={q.sort} options={SORTS} onChange={v => set({ sort: v })} />
        </span>
      </div>
      {offsets.map((offset, i) => (
        <BookPage
          key={`${key}:${offset}`}
          q={q}
          offset={offset}
          last={i === offsets.length - 1}
          onMore={next => setPages({ key, offsets: [...offsets, next] })}
          empty={filtered ? <Empty q={q} onClear={() => setParams(new URLSearchParams(), { replace: true })} /> : <Notice title="아직 문제가 없어요" body="곧 새 문제가 올라와요." />}
        />
      ))}
    </ListPage>
  )
}

/** 작은 고르기 단추. 보이는 것은 알약이고, 누르면 기기의 고르기 창이 열린다 */
function Pick<T extends string>({ label, value, options, onChange, on = false }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void; on?: boolean }) {
  const text = options.find(([v]) => v === value)?.[1] ?? label
  return (
    <label className={`press relative inline-flex h-8 items-center gap-0.5 rounded-full pl-2.5 pr-1.5 text-[13px] font-semibold ${on ? 'bg-primary text-white' : 'bg-white text-ink'}`}>
      {text}
      <ChevronDown className={`h-4 w-4 ${on ? 'text-white' : 'text-ink-2'}`} aria-hidden />
      <select aria-label={label} value={value} onChange={e => onChange(e.target.value as T)} className="absolute inset-0 cursor-pointer opacity-0">
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  )
}

const LEVEL_WORD: Record<Level, string> = { easy: '쉬운', normal: '보통', hard: '어려운' }
const SOURCE_WORD: Record<BookSource, string> = { past: '지난 문제', auto: '자동 출제 문제', user: '사용자 출제 문제' }

/** 걸러서 남은 문제가 없을 때. 켠 거르기를 그대로 문장으로 말한다 */
function Empty({ q, onClear }: { q: BookQuery; onClear: () => void }) {
  const what = `${q.level ? `${LEVEL_WORD[q.level]} ` : ''}${q.from.length === 1 ? SOURCE_WORD[q.from[0]!] : '문제'}`
  return (
    <Card className="text-center">
      <p className="text-[17px] font-bold leading-[25px] text-ink">{q.unsolved ? `남은 ${what}가 없어요` : `${what}가 아직 없어요`}</p>
      <p className="mt-1 text-[15px] leading-[22px] text-ink-2">거르기를 풀면 다른 문제를 볼 수 있어요.</p>
      <TextButton onClick={onClear} className="mt-1">
        거르기 모두 풀기
      </TextButton>
    </Card>
  )
}

function BookPage({ q, offset, last, onMore, empty }: { q: BookQuery; offset: number; last: boolean; onMore: (next: number) => void; empty: ReactNode }) {
  const navigate = useNavigate()
  const { data, error, reload } = useLoad(`book:${q.from.join(',')}:${q.level}:${q.unsolved}:${q.sort}:${offset}`, () => getBook(q, offset))
  const mine = useMyDayResult()
  const others = useGame(s => s.others)
  if (!data)
    return error ? (
      <Notice title="목록을 불러오지 못했어요" body="잠시 뒤에 다시 시도해 주세요.">
        <TextButton onClick={reload} className="-ml-4 mt-2">
          다시 불러오기
        </TextButton>
      </Notice>
    ) : (
      <Skeleton />
    )
  if (offset === 0 && data.items.length === 0) return <>{empty}</>
  const onlyUser = q.from.length === 1 && q.from[0] === 'user'
  return (
    <>
      <Card className={`!py-1 ${offset > 0 ? 'mt-3' : ''}`}>
        <ul>
          {data.items.map(item => (
            <ListRow
              key={item.id}
              to={item.kind === 'daily' ? `/archive/${item.id}` : `/community/${item.id}`}
              lead={<PuzzleMark p={item} />}
              title={
                <span className="flex items-center gap-1.5">
                  <span className="truncate">{puzzleLabel(item)}</span>
                  <DifficultyChip value={item.difficulty} />
                </span>
              }
              sub={subOf(item)}
              trail={trailOf(item, mine, others[String(item.id)])}
            />
          ))}
        </ul>
      </Card>
      {last && data.next !== null && (
        <TextButton onClick={() => onMore(data.next!)} className="mx-auto mt-2">
          더 보기
        </TextButton>
      )}
      {last && data.next === null && onlyUser && (
        <TextButton onClick={() => navigate('/friends/new')} className="mx-auto mt-2">
          <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          나도 문제 내기
        </TextButton>
      )}
    </>
  )
}

const n = (v: number) => v.toLocaleString('ko-KR')

function subOf(item: BookItem): string {
  if (item.kind === 'daily') return `지난 오늘의 문제 · ${n(item.clears)}명 도착`
  const rate = item.plays === 0 ? '아직 도전한 사람이 없어요' : `${n(item.plays)}명 중 ${n(item.clears)}명 도착`
  return item.kind === 'community' && item.authorMoves ? `${rate} · 출제자 ${item.authorMoves}번` : rate
}

function trailOf(item: BookItem, mine: ReturnType<typeof useMyDayResult>, run: Run | undefined): ReactNode {
  if (item.kind === 'daily') {
    const r = mine(item)
    return r ? (
      <>
        <Check className="h-[18px] w-[18px]" strokeWidth={2.5} aria-label="푼 문제" />
        {r.moves}번
      </>
    ) : undefined
  }
  if (run?.phase === 'finished') return run.result?.rank ? `${run.result.rank}위` : '완료'
  if (run?.phase === 'playing') return '푸는 중'
  return undefined
}

/** 그날 내가 푼 결과. 그날 오늘의 문제로 풀었거나, 지난 문제로 다시 푼 것 */
export function useMyDayResult(): (item: { id: number; date: string | null }) => { moves: number; ms: number } | null {
  const recent = useStats(s => s.stats.recent)
  const others = useGame(s => s.others)
  return item => {
    const day = item.date ? recent[item.date] : undefined
    if (day) return day
    const run: Run | undefined = others[String(item.id)]
    return run?.phase === 'finished' && run.finishedAt ? { moves: run.events.length, ms: run.finishedAt - run.startedAt } : null
  }
}

