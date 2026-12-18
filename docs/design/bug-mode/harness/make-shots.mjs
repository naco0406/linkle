// 버그판 시안: 들어갈 자리 두 곳(문제 카드, 게임 중)을 지금 앱에서 찍는다. 판의 시각이 지금 기준이어야 해서 실행할 때마다 새로 만든다.
import fs from 'node:fs'
import { puzzle } from './world.mjs'
const now = Date.now()
const P = (id, title) => ({ id, title })
const events = [
  { type: 'link', to: P(1500, '카카오'), via: '카카오', at: 11_000 },
  { type: 'link', to: P(312, '멕시코'), via: '멕시코', at: 27_000 },
]
const base = { v: 1, mode: 'community', puzzle, runId: 'capture-118', flags: [], leads: {}, outbox: 'none' }
const playing = { ...base, phase: 'playing', startedAt: now - 52_000, finishedAt: null, events, emoji: null, result: null }
const store = (others) => ({ 'linkle:run:v1': { state: { run: null, others, clockOffset: 0, seen: [] }, version: 1 }, 'linkle:player:v1': { id: '6f1d2c4a-8b3e-4f7a-9c21-5d8e0b7a3f64' } })
const phone = [390, 800]
const cfg = {
  dist: '../../../../apps/web/dist', mocks: './mocks.mjs', apiPrefix: '/api/', viewport: [1280, 800], scale: 2,
  allowHosts: ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com', 'ko.wikipedia.org', 'upload.wikimedia.org', 'thumb.wikimedia.org'],
  shots: [
    { name: 'intro', path: '/community/118', viewport: [390, 900], storage: store({}), waitFor: 'role=button[name="혼자 풀기"]',
      pins: [{ n: 1, loc: 'role=button[name="친구와 이 문제로 달리기"] >> text=친구와 이 문제로 달리기', at: 'right' }],
      probe: { '주 버튼': 'role=button[name="혼자 풀기"]', '문제 카드': 'css=main section >> nth=0' } },
    { name: 'game', path: '/community/118', viewport: phone, storage: store({ 118: playing }), waitFor: 'css=footer', wait: 3000,
      pins: [{ n: 2, loc: 'css=header b', at: 'right' }, { n: 3, loc: 'css=footer button', at: 'right' }],
      probe: { '머리': 'css=header', '목표 이름': 'css=header b', '바닥': 'css=footer', '되돌아가기': 'css=footer button' } },
  ],
}
fs.writeFileSync(new URL('./shots.json', import.meta.url), JSON.stringify(cfg, null, 2))
console.log('ok')
