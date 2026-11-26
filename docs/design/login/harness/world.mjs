// 로그인 시안의 한 세계. 오늘은 2026-11-26(목), 오늘의 링클 #14.
// 나는 "느긋한 수달 5031". 노트북 브라우저에서 19일을 풀었고 오늘까지 9일 연속이다.
export const TODAY = '2026-11-26'
const dates = []
for (const d of [2, 3, 5, 6, 9, 10, 11, 13, 14, 16]) dates.push(`2026-11-${String(d).padStart(2, '0')}`)
for (let d = 18; d <= 26; d++) dates.push(`2026-11-${d}`)
const mv = [5, 4, 6, 3, 5, 4, 7, 5, 4, 3, 5, 6, 4, 5, 4, 3, 5, 4, 6, 4, 5, 3, 4]
const ms = [131, 98, 205, 64, 150, 88, 244, 120, 95, 71, 140, 188, 101, 133, 90, 66, 128, 97, 176, 84, 119, 58, 91]
const recent = {}, moves = {}
let total = 0
dates.forEach((d, i) => { recent[d] = { moves: mv[i], ms: ms[i] * 1000 }; moves[mv[i]] = (moves[mv[i]] ?? 0) + 1; total += mv[i] })
export const stats = { v: 1, played: dates.length, streak: 9, maxStreak: 9, lastDate: TODAY, days: dates, moves, totalMoves: total, recent }
