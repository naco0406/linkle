import { Link } from 'react-router'
import { animalOf } from '@linkle/core'
import { useMyName } from '../game/player'

/**
 * "나" 단추. 네 탭 머리 오른쪽 같은 자리에 두고 내 페이지(/me)로 간다(설계 문서 18.6).
 * 내 이름의 동물 글자를 채운 파랑 원에 쓴다. 순위표 · 도전장 · 같이 달리기에서 나를 가리키는 표시(Ava me)와 같다.
 * 푼 적이 없어도 보인다. 다른 기기의 기록을 불러오려는 사람이 들어올 문이라서다.
 */
export function MeButton({ className = '' }: { className?: string }) {
  const name = useMyName()
  return (
    <Link
      to="/me"
      aria-label={`나, ${name}`}
      className={`press grid h-10 w-10 flex-none place-items-center rounded-full bg-primary text-[16px] font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${className}`}
    >
      <span aria-hidden>{animalOf(name)}</span>
    </Link>
  )
}
