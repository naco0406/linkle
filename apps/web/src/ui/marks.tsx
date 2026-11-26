import type { Puzzle } from '@linkle/core'
import { Ava } from './Friends'
import { Badge } from './list'

// 문제의 줄 앞 표시와 이름(설계 문서 17장). 출제 방식을 표시로 나눈다:
// 지난 오늘의 문제는 날짜, 자동 출제(링클이 낸 문제)는 파란 L, 사용자 출제는 출제자의 동물 글자.

type Labeled = { kind: Puzzle['kind']; number: number; date?: string | null; author?: string | null }

/** 닉네임 "엉뚱한 여우 7310"의 동물 이름 */
export const shortName = (name: string) => name.split(' ').slice(-2, -1)[0] ?? name

/** 줄과 카드에 쓰는 문제 이름 하나 */
export function puzzleLabel(p: Labeled): string {
  if (p.kind === 'daily') {
    if (!p.date) return `${p.number}번째 링클`
    return `${Number(p.date.slice(5, 7))}월 ${Number(p.date.slice(8, 10))}일 문제`
  }
  if (p.kind === 'official') return `링클 #${p.number}`
  if (p.kind === 'random') return `같이 달리기 #${p.number}`
  return p.author ? `${shortName(p.author)}님의 문제` : `사용자 출제 #${p.number}`
}

/** 파란 L. 로고와 같은 글꼴, 밑줄 없음 */
export function LMark({ size = 44 }: { size?: 44 | 22 }) {
  return (
    <span
      aria-hidden
      className={`grid flex-none place-items-center bg-primary font-brand leading-none text-white ${size === 44 ? 'h-11 w-11 rounded-[14px] text-[24px]' : 'h-[22px] w-[22px] rounded-[7px] text-[15px]'}`}
    >
      L
    </span>
  )
}

/** 문제 줄 앞 표시 */
export function PuzzleMark({ p }: { p: Labeled }) {
  if (p.kind === 'daily' && p.date) {
    const d = new Date(`${p.date}T00:00:00Z`)
    return <Badge top={d.getUTCDate()} bottom={'일월화수목금토'[d.getUTCDay()]} />
  }
  if (p.kind === 'community' && p.author) return <Ava name={p.author} size={40} className="mx-0.5" />
  if (p.kind === 'daily') return <Badge top={`#${p.number}`} />
  return <LMark />
}
