import { describe, expect, it } from 'vitest'
import { puzzleLabel, shortName } from './marks'
import { tabIndexOf } from './TabBar'

describe('문제 이름', () => {
  it('출제 방식마다 이름이 하나다', () => {
    expect(puzzleLabel({ kind: 'daily', number: 13, date: '2026-12-02' })).toBe('12월 2일 문제')
    expect(puzzleLabel({ kind: 'official', number: 30 })).toBe('링클 #30')
    expect(puzzleLabel({ kind: 'community', number: 31, author: '엉뚱한 여우 7310' })).toBe('여우님의 문제')
    expect(puzzleLabel({ kind: 'community', number: 31 })).toBe('사용자 출제 #31')
  })
  it('닉네임에서 동물 이름만 뗀다', () => {
    expect(shortName('수줍은 미어캣 9051')).toBe('미어캣')
  })
})

describe('탭', () => {
  it('문제 한 판은 문제집, 도전장과 방은 친구 탭이다', () => {
    expect(tabIndexOf('/')).toBe(0)
    expect(tabIndexOf('/book')).toBe(2)
    expect(tabIndexOf('/archive/12')).toBe(2)
    expect(tabIndexOf('/community/130')).toBe(2)
    expect(tabIndexOf('/friends/mine')).toBe(3)
    expect(tabIndexOf('/c/ABC234')).toBe(3)
    expect(tabIndexOf('/room/K7PX')).toBe(3)
    expect(tabIndexOf('/me')).toBe(-1)
  })
})
