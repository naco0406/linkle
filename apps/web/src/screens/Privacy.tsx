import type { ReactNode } from 'react'
import { ChevronLeft, ExternalLink } from 'lucide-react'
import { Link } from 'react-router'

// 개인정보 처리방침 (/privacy, 설계 문서 18.9). 링클이 무엇을 어디에 두는지 한 장으로 적는다.
// 로그인하지 않는 대부분의 사람에게 해당하는 것(이 기기, 서버)이 먼저다.

const CONTACT = 'young0406@kaist.ac.kr'
const HUB_PRIVACY = 'https://auth.naco.im/privacy'

export function Privacy() {
  return (
    <main className="mx-auto flex w-full max-w-[440px] flex-1 flex-col px-4 min-[360px]:px-5 pb-6 pt-[env(safe-area-inset-top)]">
      <header className="flex h-14 items-center">
        <Link to="/me" className="press -ml-2 flex h-10 items-center gap-0.5 rounded-full pl-1 pr-3 text-[15px] font-medium text-ink">
          <ChevronLeft className="h-5 w-5" aria-hidden />내 페이지
        </Link>
      </header>
      <h1 className="text-[22px] font-bold leading-[31px] text-ink">개인정보 처리방침</h1>
      <p className="mt-0.5 text-[15px] leading-[22px] text-ink-2">2026년 11월 · 링클이 무엇을 어디에 두는지</p>

      <Section title="이 기기에 두는 것">
        <li>익명 번호와 자동으로 정한 이름(예: 느긋한 수달 5031)</li>
        <li>내 기록: 푼 날, 이동 횟수, 걸린 시간</li>
        <li>풀던 판, 받은 도전장과 보낸 도전장의 코드</li>
      </Section>

      <Section title="서버에 두는 것">
        <li>익명 번호와 이름</li>
        <li>판의 기록: 지나온 문서, 이동 횟수, 시간</li>
        <li>낸 문제, 보낸 도전장</li>
      </Section>

      <Section title="카카오로 로그인하면">
        <li>로그인은 naco.im 로그인(auth.naco.im)을 거쳐요.</li>
        <li>링클이 받는 것은 링클 전용 번호와 로그인한 서비스 이름(카카오)뿐이에요. 이름 · 이메일 · 사진은 받지 않아요.</li>
        <li>
          <a href={HUB_PRIVACY} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-medium text-primary underline-offset-2 hover:underline">
            auth.naco.im 처리방침
            <ExternalLink className="h-3 w-3" aria-hidden />
          </a>
        </li>
      </Section>

      <Section title="연결 끊기">
        <li>내 페이지의 "연결 끊기"를 누르면 연결 정보를 바로 지워요. 기록은 익명 번호에 남아요.</li>
      </Section>

      <Section title="맡기는 곳과 문의">
        <li>서버와 DB: Cloudflare</li>
        <li>
          문의:{' '}
          <a href={`mailto:${CONTACT}`} className="font-medium text-primary underline-offset-2 hover:underline">
            {CONTACT}
          </a>
        </li>
      </Section>
    </main>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="mb-2 text-[17px] font-bold leading-[25px] text-ink">{title}</h2>
      <ul className="list-disc space-y-1 pl-5 text-[15px] leading-[23px] text-ink">{children}</ul>
    </section>
  )
}
