import fs from 'node:fs'
import { stats } from './world.mjs'
const store = () => ({
  'linkle:run:v1': { state: { run: null, others: {}, clockOffset: 0, seen: [] }, version: 1 },
  'linkle:player:v1': { id: '6f1d2c4a-8b3e-4f7a-9c21-5d8e0b7a3f64' },
  'linkle:stats:v1': { state: { stats, celebrate: null }, version: 1 },
})
const fresh = () => ({
  'linkle:run:v1': { state: { run: null, others: {}, clockOffset: 0, seen: [] }, version: 1 },
  'linkle:player:v1': { id: '6f1d2c4a-8b3e-4f7a-9c21-5d8e0b7a3f64' },
})
const cfg = {
  dist: '../../../../apps/web/dist', mocks: './mocks.mjs', apiPrefix: '/api/', viewport: [1280, 800], scale: 2,
  allowHosts: ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'],
  shots: [
    { name: 'me', path: '/me', viewport: [390, 800], storage: store(), waitFor: 'text=9일 연속', wait: 500 },
    { name: 'me-bottom', path: '/me', viewport: [390, 800], storage: store(), waitFor: 'text=9일 연속', wait: 500,
      actions: [{ scroll: ['css=html', 2000] }, { wait: 300 }],
      pins: [
        { n: 4, loc: 'text=기록은 이 기기에 있어요' },
      ] },
    { name: 'home', path: '/', viewport: [390, 800], storage: store(), waitFor: 'text=Linkle', wait: 600,
      pins: [{ n: 1, loc: 'role=button[name="연속 9일"]' }, { n: 2, loc: 'text=내 기록' }] },
    { name: 'home-new', path: '/', viewport: [390, 800], storage: fresh(), waitFor: 'text=Linkle', wait: 600,
      pins: [{ n: 3, loc: 'role=button[name="게임 방법"]' }] },
    { name: 'about', path: '/about', viewport: [390, 800], storage: store(), waitFor: 'text=위키백과 글', wait: 300,
      pins: [{ n: 3, loc: 'text=게임에 맞게 바꾼 점' }] },
  ],
}
fs.writeFileSync(new URL('./shots.json', import.meta.url), JSON.stringify(cfg, null, 2))
console.log('ok')
