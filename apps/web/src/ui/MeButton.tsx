import { Link } from 'react-router'
import { Check } from 'lucide-react'
import { animalOf } from '@linkle/core'
import { useAuth } from '../game/auth'
import { useMyName } from '../game/player'

/**
 * "나" 단추. 네 탭 머리 오른쪽 같은 자리에 두고 내 페이지(/me)로 간다(설계 문서 18.6).
 * 내 이름의 동물 글자를 채운 파랑 원에 쓴다. 순위표 · 도전장 · 같이 달리기에서 나를 가리키는 표시(Ava me)와 같다.
 * 푼 적이 없어도 보인다. 다른 기기의 기록을 불러오려는 사람이 들어올 문이라서다.
 */
export function MeButton({ className = '' }: { className?: string }) {
  const name = useMyName()
  const linked = useAuth(s => s.linked !== null)
  return (
    <Link
      to="/me"
      aria-label={`나, ${name}${linked ? ', 카카오로 지키는 중' : ''}`}
      className={`press relative grid h-10 w-10 flex-none place-items-center rounded-full bg-primary text-[16px] font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${className}`}
    >
      <span aria-hidden>{animalOf(name)}</span>
      {/* 지키는 중이면 작은 체크(18.6) */}
      {linked && (
        <span aria-hidden className="absolute -bottom-[3px] -right-[3px] grid h-[18px] w-[18px] place-items-center rounded-full bg-white text-primary shadow-[0_0_0_2px_var(--color-secondary)]">
          <Check className="h-[11px] w-[11px]" strokeWidth={2.6} />
        </span>
      )}
    </Link>
  )
}
