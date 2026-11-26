import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { startAuth } from './game/auth'
import { startPwa } from './game/pwa'
import { startSync } from './game/sync'
import './index.css'

// 서버와 맞추는 일(완료 제출, 날짜 확인)은 화면과 따로 돈다
startSync()
// 홈 화면에 추가할 수 있게 서비스 워커를 올리고 설치 창을 받아 둔다
startPwa()
// 결과를 받기 전에 닫았던 카카오 로그인을 이어서 묻는다(설계 문서 18.2)
startAuth()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
