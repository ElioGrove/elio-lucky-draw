import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { effectScope } from 'vue'
import { getDefaultPersonList } from '@/store/data'
import { usePersonConfig } from '@/store/personConfig'
import { usePrizeConfig } from '@/store/prizeConfig'
import { useDrawSession } from './useDrawSession'

function setup(count = 5) {
  setActivePinia(createPinia())
  const people = usePersonConfig()
  const prizes = usePrizeConfig()
  people.addNotPersonList(getDefaultPersonList(count))
  const scope = effectScope()
  onTestFinished(() => scope.stop())
  const session = scope.run(() => useDrawSession(vi.fn()))!
  const prize = prizes.getCurrentPrize
  const start = (size: number) => session.start(prize, session.poolFor(prize), size, 10)
  return { session, prize, people, prizes, start }
}

describe('draw session', () => {
  it('rejects an outdated pool, cancelled draw or reduced quota before committing', () => {
    const { session, prize, people, start } = setup()
    const pool = session.poolFor(prize)
    people.deletePerson(pool[0])
    expect(session.start(prize, pool, 3, 10)).toBe(false)
    expect(start(1.5)).toBe(false)
    expect(start(3)).toBe(true)
    expect(session.pendingCount).toBe(3)
    expect(start(3)).toBe(false)
    session.cancel()
    expect(session.commit()).toBeNull()
    expect(start(3)).toBe(true)
    prize.count = 2
    expect(session.commit()).toBeNull()
    expect(people.getAlreadyPersonList).toHaveLength(0)
    expect(prize.isUsedCount).toBe(0)
  })

  it('redraws without consuming a slot and voids only the original batch once', () => {
    const { session, prize, people, prizes, start } = setup()
    const batches = [{ id: 'a', count: 2, isUsedCount: 0 }, { id: 'b', count: 1, isUsedCount: 0 }]
    prize.separateCount = { enable: true, countList: batches }
    expect(start(3)).toBe(false)
    expect(start(2)).toBe(true)
    const winners = session.commit()!
    expect(session.commit()).toBeNull()
    const first = session.committedRound.value!
    const replacement = session.changeWinner(first, 0, true)!.replacement!
    expect(winners).not.toContain(replacement)
    expect(session.voidRound(first)).toBe(false)
    expect(batches.map(batch => batch.isUsedCount)).toEqual([2, 0])
    const current = session.committedRound.value!
    expect(session.voidRound(current)).toBe(true)
    expect(session.voidRound(current)).toBe(false)
    expect(batches.map(batch => batch.isUsedCount)).toEqual([0, 0])
    expect(people.getAlreadyPersonList).toHaveLength(0)
    expect(prizes.getAuditLog.map(entry => entry.action)).toEqual(['void_round', 'redraw_winner'])
  })

  it('requires explicit consent to void without a replacement when the pool is empty', () => {
    const { session, prize, prizes, start } = setup(1)
    expect(start(1)).toBe(true)
    session.commit()
    const round = session.committedRound.value!
    expect(session.changeWinner(round, 0, true)).toBeNull()
    expect(prize.isUsedCount).toBe(1)
    expect(session.changeWinner(round, 0, false)?.replacement).toBeUndefined()
    expect(prize.isUsedCount).toBe(0)
    expect(session.committedRound.value).toBeNull()
    expect(prizes.getAuditLog[0].action).toBe('void_winner')
  })

  it('advances a completed prize only on continue', () => {
    const { session, prize, prizes, start } = setup()
    expect(start(3)).toBe(true)
    session.commit()
    expect(prizes.getCurrentPrize).toBe(prize)
    session.finalize()
    session.finalize()
    expect(prizes.getCurrentPrize).toBe(prizes.getPrizeConfig[1])
  })
})
