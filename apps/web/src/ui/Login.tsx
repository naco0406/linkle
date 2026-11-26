import { useEffect, type ReactNode } from 'react'
import { Check, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import { begin, cancel, choose, clearNote, reopen, useAuth, type Summary } from '../game/auth'
import { Cta, TextButton } from './cards'
import { Sheet, Toast } from './parts'

// 카카오 로그인 화면 조각(설계 문서 18.6, 시안 docs/design/login).

/** 카카오 말풍선 심볼. 카카오 디자인 가이드대로 모양 · 비율 · 색(#000)을 바꾸지 않는다 */
export function KakaoSymbol({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden className="flex-none">
      <path fill="#000" d="M12 3.5C6.75 3.5 2.5 6.86 2.5 11c0 2.66 1.75 5 4.4 6.33l-1 3.66c-.09.33.28.6.57.4l4.37-2.9c.38.04.77.06 1.16.06 5.25 0 9.5-3.36 9.5-7.5S17.25 3.5 12 3.5z" />
    </svg>
  )
}

/** 노란 카카오 표시(작은 네모). "카카오로 지키는 중이에요" 앞에 둔다 */
export function KakaoMark({ size = 16 }: { size?: number }) {
  return (
    <span className="grid flex-none place-items-center rounded-[5px] bg-[#fee500]" style={{ width: size, height: size }} aria-hidden>
      <KakaoSymbol size={Math.round(size * 0.7)} />
    </span>
  )
}

/**
 * 카카오 로그인 단추. 카카오 디자인 가이드: 바탕 #FEE500, 심볼 #000, 글자 #000 85%, 모서리 12, 문구는 "카카오 로그인".
 * "기록 지키기"는 단추가 아니라 카드 제목이 말한다. 노란 단추는 내 페이지에만 둔다(18.6)
 */
export function KakaoButton({ className = '' }: { className?: string }) {
  const busy = useAuth(s => s.phase.kind !== 'idle')
  return (
    <button
      onClick={() => void begin()}
      disabled={busy}
      className={`press flex h-[52px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#fee500] text-[16px] font-semibold text-black/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60 ${className}`}
    >
      <KakaoSymbol />
      카카오 로그인
    </button>
  )
}

/**
 * 내 페이지 맨 위의 로그인 카드. 기록이 있으면 "지켜 둘까요", 없으면 "불러올까요"로 말한다.
 * 지킬 기록이 없는 사람(새 기기를 막 연 사람)에게 "지켜 둘까요"는 맞지 않아서다
 */
export function LoginCard({ played }: { played: number }) {
  const fresh = played === 0
  return (
    <section id="login" aria-label="카카오로 기록 지키기" className="scroll-mt-4 rounded-[20px] bg-white p-4 shadow-[0_10px_28px_-16px_rgb(51_102_204/0.35)] min-[360px]:p-5">
      <h2 className="text-[17px] font-bold leading-[25px] text-ink">{fresh ? '다른 기기에서 하던 기록이 있나요?' : '기록을 지켜 둘까요?'}</h2>
      <p className="mt-1 text-[15px] leading-[23px] text-ink-2">
        {fresh
          ? '카카오로 지켜 둔 기록이 있으면 로그인해서 불러와요. 달력과 연속 기록이 그대로 돌아와요.'
          : `카카오로 로그인해 두면 휴대폰을 바꾸거나 브라우저 데이터를 지워도 ${played}일의 기록이 이어져요.`}
      </p>
      <KakaoButton className="mt-4" />
      <p className="mt-2.5 text-center text-[13px] leading-5 text-ink-2">
        {fresh ? '이름 · 이메일은 받지 않아요' : '로그인하지 않아도 다 쓸 수 있어요'} ·{' '}
        <Link to="/privacy" className="font-medium text-ink underline-offset-2 hover:underline">
          처리방침
        </Link>
      </p>
    </section>
  )
}

/**
 * 어느 화면에서든 뜨는 로그인 시트와 알림. 앱의 바깥 틀(App)에 한 번 둔다.
 * 결과를 받기 전에 앱을 닫았다 열어도(홈 화면 앱) 여기서 이어진다
 */
export function AuthLayer() {
  const phase = useAuth(s => s.phase)
  const note = useAuth(s => s.note)
  return (
    <>
      {phase.kind === 'waiting' && <Waiting opened={phase.opened} />}
      {phase.kind === 'merge' && <MergeSheet here={phase.here} kakao={phase.kakao} merged={phase.merged} />}
      {phase.kind === 'busy' && <Busy />}
      {note && <Toast message={note} onDone={clearNote} />}
    </>
  )
}

function Waiting({ opened }: { opened: boolean }) {
  return (
    <Sheet title="카카오에서 로그인하고 돌아와 주세요" onClose={cancel}>
      <div className="relative mx-auto mt-3 grid h-14 w-14 place-items-center rounded-full bg-[#fee500]">
        <span className="absolute -inset-1.5 animate-spin rounded-full border-[3px] border-[#e8edf5] border-t-primary" aria-hidden />
        <KakaoSymbol size={26} />
      </div>
      <p className="mt-4 text-center text-[15px] leading-[23px] text-ink-2">
        {opened ? (
          <>
            새 창에서 카카오 로그인이 열렸어요.
            <br />
            끝나면 이 화면이 저절로 넘어가요.
          </>
        ) : (
          '로그인 창이 열리지 않았어요. 아래 단추로 열어 주세요.'
        )}
      </p>
      <ol className="mt-4 grid gap-2 rounded-[14px] bg-secondary px-4 py-3 text-[14px] leading-5 text-ink">
        <Step n={1} done>
          링클에서 로그인 시작
        </Step>
        <Step n={2}>카카오에서 로그인</Step>
        <Step n={3}>그 창을 닫고 링클로 돌아오기</Step>
      </ol>
      {opened ? (
        <div className="-mx-4 mt-3 flex justify-between">
          <TextButton onClick={reopen}>창 다시 열기</TextButton>
          <TextButton onClick={cancel} className="!text-ink-2">
            그만두기
          </TextButton>
        </div>
      ) : (
        <>
          <Cta onClick={reopen} className="mt-5">
            카카오 창 열기
          </Cta>
          <div className="mt-1 flex justify-center">
            <TextButton onClick={cancel} className="!text-ink-2">
              그만두기
            </TextButton>
          </div>
        </>
      )}
    </Sheet>
  )
}

function Step({ n, done = false, children }: { n: number; done?: boolean; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2.5">
      <span className={`grid h-[22px] w-[22px] flex-none place-items-center rounded-full text-[12px] font-bold ${done ? 'bg-primary text-white' : 'bg-white text-primary'}`} aria-hidden>
        {done ? <Check className="h-3.5 w-3.5" strokeWidth={2.6} /> : n}
      </span>
      {children}
    </li>
  )
}

/**
 * "이 기기의 기록을 카카오 기록에 합칠까요?"(18.4). 합친 뒤의 숫자를 미리 보여 주고 묻는다.
 * 경고는 누구의 기기인지 짐작하지 않고 되돌릴 수 없다는 사실만 말한다. 시트를 내리면 아무것도 바뀌지 않는다
 */
function MergeSheet({ here, kakao, merged }: { here: Summary; kakao: Summary; merged: Summary }) {
  const rows: [string, (s: Summary) => number, string][] = [
    ['푼 날', s => s.days, '일'],
    ['연속', s => s.streak, '일'],
    ['낸 문제', s => s.made, '개'],
  ]
  const short = (name: string) => name.replace(/\s\d+$/, '')
  return (
    <Sheet title="이 기기의 기록을 카카오 기록에 합칠까요?" onClose={cancel}>
      <p className="text-[15px] leading-[23px] text-ink-2">이 카카오 계정에는 다른 기기에서 쌓은 기록이 있어요. 합치면 두 기기에서 푼 날이 하나로 이어져요.</p>
      <div className="mt-4 grid grid-cols-[64px_1fr_1fr_1fr] rounded-[16px] bg-secondary px-1 py-1.5 text-center tabular-nums" role="table" aria-label="합치기 전과 뒤">
        <span role="columnheader" />
        {[
          ['이 기기', here],
          ['카카오', kakao],
          ['합치면', merged],
        ].map(([label, s], i) => (
          <span key={i} role="columnheader" className={`flex flex-col justify-center py-1.5 text-[13px] leading-[18px] ${i === 2 ? 'rounded-t-[12px] bg-white font-semibold text-primary' : 'text-ink-2'}`}>
            {label as string}
            <b className={`truncate px-1 text-[14px] font-semibold ${i === 2 ? 'text-primary' : 'text-ink'}`}>{short((s as Summary).name)}</b>
          </span>
        ))}
        {rows.map(([label, get, unit], r) => (
          <Row key={label} label={label} values={[get(here), get(kakao), get(merged)]} unit={unit} last={r === rows.length - 1} />
        ))}
      </div>
      <p className="mt-3 flex w-fit items-center gap-2 rounded-[14px] bg-[#fdf3d8] px-3.5 py-2.5 text-[14px] leading-[21px] text-[#6b4d00]">
        <TriangleAlert className="h-[18px] w-[18px] flex-none text-[#9a6a00]" strokeWidth={1.75} aria-hidden />
        합치면 되돌릴 수 없어요.
      </p>
      <Cta onClick={() => void choose('merge')} className="mt-4">
        합치기
      </Cta>
      <button
        onClick={() => void choose('switch')}
        className="press mt-2 flex h-[52px] w-full items-center justify-center rounded-full bg-secondary text-[16px] font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        합치지 않고 카카오 기록 보기
      </button>
    </Sheet>
  )
}

function Row({ label, values, unit, last }: { label: string; values: number[]; unit: string; last: boolean }) {
  return (
    <>
      <span className="flex h-10 items-center pl-3 text-[14px] text-ink-2">{label}</span>
      {values.map((v, i) => (
        <span key={i} className={`flex h-10 items-center justify-center text-[15px] ${i === 2 ? `bg-white font-bold text-primary ${last ? 'rounded-b-[12px]' : ''}` : 'text-ink'}`}>
          {v}
          <small className="ml-px text-[13px] font-medium">{unit}</small>
        </span>
      ))}
    </>
  )
}

/** 합치거나 갈아 끼우는 동안. 끝나면 화면을 다시 연다 */
function Busy() {
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[rgb(30_40_60/0.36)]" role="status" aria-live="polite">
      <div className="flex items-center gap-3 rounded-full bg-white px-5 py-3 text-[15px] font-medium text-ink shadow-lg">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#e8edf5] border-t-primary" aria-hidden />
        기록을 맞추고 있어요
      </div>
    </div>
  )
}
