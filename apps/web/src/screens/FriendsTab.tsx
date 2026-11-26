import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { ChevronRight, Pencil, Plus, ScanQrCode, Send, Users } from 'lucide-react'
import { formatClock, isRoomCode, kstDate, normalizeRoomCode, type Run } from '@linkle/core'
import { ApiError, createRoom, getMine, getSent, type MineRow, type SentResult } from '../game/api'
import { readInbox, type InboxItem } from '../game/inbox'
import { markCreated } from '../game/room'
import { myName } from '../game/player'
import { markSeen, readSent, seenOf } from '../game/sent'
import { solvedIds, useGame } from '../game/store'
import { useLoad } from '../game/useLoad'
import { Card, Cta, TextButton } from '../ui/cards'
import { Ava, EmojiSq, sendChallenge } from '../ui/Friends'
import { ListPage } from '../ui/list'
import { PuzzleMark, puzzleLabel, shortName } from '../ui/marks'
import { Modal, Sheet, Spinner, Toast } from '../ui/parts'
import { QrScanner } from '../ui/QrScanner'

/**
 * 친구 탭(설계 문서 17장). 아는 사람과 하는 일만 둔다: 같이 달리기(지금 부르기), 도전장(따로 주고받기), 내가 낸 문제(친구에게 낼 거리).
 * 모르는 사람과의 순위표는 문제집에 있다.
 */
export function FriendsTab() {
  const [toast, setToast] = useState<string | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  return (
    <ListPage title="친구" desc="아는 사람끼리 겨뤄요. 순위는 그 판 안에만 있어요.">
      <RaceCard onToast={setToast} />
      <ChallengeCard onToast={setToast} />
      <MineCard />
      {toast && <Toast message={toast} onDone={clearToast} />}
    </ListPage>
  )
}

/** 같이 달리기: 누르면 바로 방이 생긴다(usagi-volleyball의 같이 하기와 같다) */
function RaceCard({ onToast }: { onToast: (m: string) => void }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [joining, setJoining] = useState(false)
  const [scan, setScan] = useState(false)
  const make = async () => {
    setBusy(true)
    try {
      const { code } = await createRoom()
      markCreated(code)
      navigate(`/room/${code}`)
    } catch (e) {
      onToast(e instanceof ApiError && e.code === 'busy' ? '오늘은 같이 달리기가 붐벼요. 오전 9시에 다시 열려요. 도전장은 그대로 보낼 수 있어요.' : '방을 만들지 못했어요. 잠시 뒤에 다시 눌러 주세요.')
      setBusy(false)
    }
  }
  return (
    <Card>
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 flex-none place-items-center rounded-[14px] bg-primary text-white">
          <Users className="h-[22px] w-[22px]" strokeWidth={1.75} aria-hidden />
        </span>
        <span className="min-w-0">
          <b className="block text-[16px] font-semibold leading-[22px] text-ink">같이 달리기</b>
          <span className="block text-[14px] leading-5 text-ink-2">2~8명이 같은 문제로 동시에 출발해요</span>
        </span>
      </div>
      <Cta onClick={make} disabled={busy} className="mt-4">
        {busy ? <Spinner className="h-6 w-6 text-white" /> : '방 만들기'}
      </Cta>
      <div className="-mb-3 mt-1 flex justify-center">
        <TextButton onClick={() => setJoining(true)}>코드로 들어가기</TextButton>
        <TextButton onClick={() => setScan(true)}>
          <ScanQrCode className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
          QR 찍기
        </TextButton>
      </div>
      {joining && <JoinByCode onClose={() => setJoining(false)} onJoin={code => navigate(`/room/${code}`)} />}
      {scan && <QrScanner own="" onRoom={code => (setScan(false), navigate(`/room/${code}`))} onClose={() => setScan(false)} />}
    </Card>
  )
}

function JoinByCode({ onClose, onJoin }: { onClose: () => void; onJoin: (code: string) => void }) {
  const [value, setValue] = useState('')
  const code = normalizeRoomCode(value)
  return (
    <Modal title="코드로 들어가기" onClose={onClose}>
      <p className="mb-3 text-[15px] leading-[22px] text-ink-2">친구 화면에 보이는 네 글자를 넣어 주세요.</p>
      <input
        autoFocus
        value={value}
        onChange={e => setValue(e.target.value.slice(0, 6))}
        onKeyDown={e => e.key === 'Enter' && isRoomCode(code) && onJoin(code)}
        inputMode="text"
        autoCapitalize="characters"
        autoComplete="off"
        aria-label="방 코드"
        placeholder="K7PX"
        className="h-14 w-full rounded-[14px] bg-secondary px-4 text-center text-[28px] font-extrabold tracking-[0.2em] text-primary uppercase placeholder:text-[#c5d2ea] focus:outline-2 focus:outline-primary"
      />
      <Cta className="mt-4" disabled={!isRoomCode(code)} onClick={() => onJoin(code)}>
        들어가기
      </Cta>
    </Modal>
  )
}

/** 카드 제목과 오른쪽 작은 글자 단추 */
function CardHead({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3">
      <h2 className="text-[17px] font-bold leading-[25px] text-ink">{title}</h2>
      {action}
    </div>
  )
}

function HeadButton({ onClick, icon, children }: { onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button onClick={onClick} className="press -mr-2 inline-flex h-9 items-center gap-1 rounded-full px-2 text-[15px] font-semibold text-primary">
      {icon}
      {children}
    </button>
  )
}

/** 한 줄. 왼쪽 표시, 제목과 설명, 오른쪽 할 일 */
function Row({ lead, title, sub, trail, onClick }: { lead: ReactNode; title: ReactNode; sub: ReactNode; trail: ReactNode; onClick: () => void }) {
  return (
    <li className="border-t border-[#eef1f5] first:border-t-0">
      <button onClick={onClick} className="press -mx-2 flex min-h-[68px] w-[calc(100%+16px)] items-center gap-3 rounded-xl px-2 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-primary">
        <span className="flex-none">{lead}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[16px] font-semibold leading-[22px] text-ink">
            <span className="truncate">{title}</span>
          </span>
          <span className="block truncate text-[14px] leading-5 text-ink-2">{sub}</span>
        </span>
        <span className="flex flex-none items-center gap-1 text-[14px] font-semibold text-primary">{trail}</span>
      </button>
    </li>
  )
}

const NEW = <span className="inline-flex h-5 flex-none items-center rounded-full bg-primary px-[7px] text-[12px] font-semibold text-white">새로</span>
const chevron = <ChevronRight className="h-[18px] w-[18px] text-[#b3bcc6]" aria-hidden />

const inboxLabel = (x: InboxItem) => puzzleLabel({ kind: x.kind as Run['puzzle']['kind'], number: x.number })

/** 도전장: 받은 것(안 푼 것만)과 보낸 것의 결과 */
function ChallengeCard({ onToast }: { onToast: (m: string) => void }) {
  const navigate = useNavigate()
  const others = useGame(s => s.others)
  const solved = useMemo(() => solvedIds({ run: null, others }), [others])
  const [sending, setSending] = useState(false)
  const inbox = readInbox().filter(x => !solved.includes(x.puzzleId)).slice(0, 3)
  const sentCodes = readSent().map(x => x.code)
  const { data } = useLoad(`sent:${sentCodes.join(',')}`, () => (sentCodes.length ? getSent(sentCodes) : Promise.resolve({ items: [] })))
  // 새 결과가 있는 것, 내 기록이 넘어간 것을 먼저
  const sent = [...(data?.items ?? [])]
    .sort((a, b) => Number(b.finished > seenOf(b.code)) - Number(a.finished > seenOf(a.code)) || b.beaten - a.beaten || sentCodes.indexOf(a.code) - sentCodes.indexOf(b.code))
    .slice(0, 4)
  const empty = inbox.length === 0 && sentCodes.length === 0

  const open = (r: SentResult) => {
    markSeen(r.code, r.finished)
    navigate(`/c/${r.code}`)
  }

  return (
    <Card className={`mt-3 ${empty ? '' : '!pb-1'}`}>
      <CardHead title="도전장" action={<HeadButton onClick={() => setSending(true)} icon={<Send className="h-4 w-4" strokeWidth={2} aria-hidden />}>보내기</HeadButton>} />
      {empty ? (
        <ol className="mt-2 grid gap-1">
          {['문제집에서 문제를 하나 풀어요', <>도착 화면에서 <b className="font-semibold text-primary">도전장 보내기</b>를 눌러요</>, '친구가 풀면 누가 이겼는지 여기에 떠요'].map((t, i) => (
            <li key={i} className="flex min-h-10 items-center gap-3 text-[15px] leading-[22px] text-ink">
              <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-secondary text-[13px] font-bold text-primary">{i + 1}</span>
              <span>{t}</span>
            </li>
          ))}
        </ol>
      ) : (
        <ul className="mt-1">
          {inbox.map(x => (
            <Row
              key={x.code}
              lead={<Ava name={x.name} size={40} />}
              title={`${shortName(x.name)}님의 도전장`}
              sub={`${inboxLabel(x)} · ${x.moves}번 ${formatClock(x.ms)}`}
              trail="도전하기"
              onClick={() => navigate(`/c/${x.code}`)}
            />
          ))}
          {sent.map(r => (
            <SentRow key={r.code} r={r} onClick={() => open(r)} />
          ))}
          {!data && sentCodes.length > 0 && <li className="h-[68px] animate-pulse rounded-xl bg-secondary/60" aria-label="불러오는 중" />}
        </ul>
      )}
      {sending && (
        <SendSheet
          onClose={() => setSending(false)}
          onSent={m => {
            setSending(false)
            onToast(m)
          }}
        />
      )}
    </Card>
  )
}

function SentRow({ r, onClick }: { r: SentResult; onClick: () => void }) {
  const fresh = r.finished > seenOf(r.code)
  const label = puzzleLabel({ kind: r.puzzle.kind, number: r.puzzle.number, date: r.puzzle.date })
  const show = (v: { ms: number; moves: number }) => (r.byAuthor ? `${v.moves}번` : formatClock(v.ms))
  if (r.beaten > 0 && r.best)
    return (
      <Row
        lead={<Ava name={r.best.name} size={40} />}
        title={
          <span className="flex items-center gap-1.5">
            <span className="truncate">{r.beaten > 1 ? `${shortName(r.best.name)}님 외 ${r.beaten - 1}명이 내 기록을 넘었어요` : `${shortName(r.best.name)}님이 내 기록을 넘었어요`}</span>
            {fresh && NEW}
          </span>
        }
        sub={`${label} · ${show(r.best)}, 나는 ${show(r.mine)}`}
        trail="보기"
        onClick={onClick}
      />
    )
  return (
    <Row
      lead={<Ava name={myName()} me size={40} />}
      title={
        <span className="flex items-center gap-1.5">
          <span className="truncate">내 도전장 · {label}</span>
          {fresh && NEW}
        </span>
      }
      sub={r.finished === 0 ? '아직 아무도 풀지 않았어요' : `${r.finished}명 도전, 아직 아무도 못 넘었어요`}
      trail={chevron}
      onClick={onClick}
    />
  )
}

/** 풀어 본 문제 중 하나를 골라 도전장으로 보낸다. 오늘의 문제는 1차에서 뺐다(16.7) */
function SendSheet({ onClose, onSent }: { onClose: () => void; onSent: (message: string) => void }) {
  const others = useGame(s => s.others)
  const [busy, setBusy] = useState<string | null>(null)
  const runs = Object.values(others)
    .filter(r => r.phase === 'finished' && !r.stopped && !r.room && r.puzzle.kind !== 'random' && r.finishedAt)
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
    .slice(0, 12)
  const today = kstDate(Date.now())
  const when = (at: number) => {
    const d = kstDate(at)
    if (d === today) return '오늘'
    if (d === kstDate(Date.now() - 86_400_000)) return '어제'
    return `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`
  }
  return (
    <Sheet title="어떤 기록으로 보낼까요" onClose={onClose}>
      <p className="text-[15px] leading-[22px] text-ink-2">풀어 본 문제만 보낼 수 있어요. 오늘의 문제는 빼요.</p>
      {runs.length === 0 ? (
        <p className="py-6 text-center text-[15px] leading-[22px] text-ink-2">아직 풀어 본 문제가 없어요. 문제집에서 하나 풀어 보세요.</p>
      ) : (
        <ul className="mt-1">
          {runs.map(r => (
            <Row
              key={r.runId}
              lead={<PuzzleMark p={r.puzzle} />}
              title={puzzleLabel(r.puzzle)}
              sub={
                <span className="flex items-center gap-1">
                  {when(r.finishedAt!)} · {r.events.length}번 {formatClock(r.finishedAt! - r.startedAt)}
                  <span className="ml-1 flex gap-[3px]">
                    {(r.emoji ?? []).slice(-6).map((e, i) => (
                      <EmojiSq key={i} emoji={e} size={14} />
                    ))}
                  </span>
                </span>
              }
              trail={busy === r.runId ? <Spinner className="h-5 w-5 text-primary" /> : <Send className="h-[18px] w-[18px]" strokeWidth={1.75} aria-label="보내기" />}
              onClick={async () => {
                if (busy) return
                setBusy(r.runId)
                onSent(await sendChallenge(r))
              }}
            />
          ))}
        </ul>
      )}
      <p className="mt-2 text-center text-[13px] leading-5 text-ink-2">같은 링크로 푼 사람끼리만 순위가 생겨요</p>
    </Sheet>
  )
}

/** 내가 낸 문제: 줄마다 다음에 할 일 하나 */
function MineCard() {
  const navigate = useNavigate()
  const { data } = useLoad('mine', () => getMine())
  const items = data?.items ?? []
  const next = (m: MineRow) => (m.status === 'draft' ? '풀기' : m.canPublish ? '올리기' : m.status === 'published' ? '문제집에 있어요' : '보내기')
  return (
    <Card className={`mt-3 ${items.length ? '!pb-1' : ''}`}>
      <CardHead
        title="내가 낸 문제"
        action={items.length > 0 && <HeadButton onClick={() => navigate('/friends/new')} icon={<Plus className="h-4 w-4" strokeWidth={2} aria-hidden />}>새로 내기</HeadButton>}
      />
      {!data ? (
        <div className="mt-2 h-[68px] animate-pulse rounded-xl bg-secondary/60" aria-label="불러오는 중" />
      ) : items.length === 0 ? (
        <>
          <p className="mt-1 text-[15px] leading-[22px] text-ink-2">두 문서를 골라 직접 풀면, 그 문제로 친구에게 도전장을 보내거나 같이 달릴 수 있어요.</p>
          <TextButton onClick={() => navigate('/friends/new')} className="-mb-2 -ml-4 mt-1">
            <Pencil className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            문제 내기
          </TextButton>
        </>
      ) : (
        <>
          <ul className="mt-1">
            {items.slice(0, 3).map(m => (
              <Row
                key={m.id}
                lead={<span className="grid h-11 w-11 place-items-center rounded-[14px] bg-secondary text-[17px] font-bold tabular-nums text-primary">#{m.number}</span>}
                title={`${m.start_title} → ${m.end_title}`}
                sub={m.status === 'draft' ? '직접 풀어야 보낼 수 있어요' : `친구 ${m.plays}명 중 ${m.clears}명 도착${m.shorter ? `, 나보다 짧게 ${m.shorter}명` : ''}`}
                trail={m.status === 'published' ? <span className="font-medium text-ink-2">{next(m)}</span> : next(m)}
                onClick={() => navigate(`/friends/mine/${m.id}`)}
              />
            ))}
          </ul>
          {items.length > 3 && (
            <TextButton onClick={() => navigate('/friends/mine')} className="mx-auto -mt-1 !flex w-fit">
              모두 보기 ({items.length})
            </TextButton>
          )}
        </>
      )}
    </Card>
  )
}
