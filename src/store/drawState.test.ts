import type { IPersonConfig } from '@/types/storeType'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { parseConfig } from '@/utils/configSchema'
import { usePersonConfig } from './personConfig'
import { usePrizeConfig } from './prizeConfig'

function createPerson(): IPersonConfig {
  return {
    id: 1,
    uid: 'P001',
    name: 'Test Person',
    department: 'Engineering',
    identity: 'Engineer',
    avatar: '',
    x: 1,
    y: 1,
    createTime: '',
    updateTime: '',
    wins: [],
  }
}

describe('draw state consistency', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('clears the drawable current prize when all prizes are deleted', () => {
    const prizeStore = usePrizeConfig()

    prizeStore.deleteAllPrizeConfig()

    expect(prizeStore.prizeConfig.prizeList).toEqual([])
    expect(prizeStore.getCurrentPrize.isShow).toBe(false)
  })

  it('rolls back prize and batch counters when a winner is removed', () => {
    const prizeStore = usePrizeConfig()
    const personStore = usePersonConfig()
    const prize = prizeStore.prizeConfig.prizeList[0]
    const person = createPerson()

    prize.isUsed = true
    prize.isUsedCount = 1
    prize.separateCount.countList = [{ id: 'batch-1', count: 1, isUsedCount: 1 }]
    personStore.addNotPersonList([person])
    personStore.addAlreadyPersonList([person], prize)

    personStore.moveAlreadyToNot(person)

    expect(person.wins).toEqual([])
    expect(prize.isUsed).toBe(false)
    expect(prize.isUsedCount).toBe(0)
    expect(prize.separateCount.countList[0].isUsedCount).toBe(0)
  })

  it('excludes an existing winner when a numeric prize id is persisted as a string', () => {
    const prizeStore = usePrizeConfig()
    const personStore = usePersonConfig()
    const prize = prizeStore.prizeConfig.prizeList[0]
    const person = createPerson()

    const saved = JSON.parse(JSON.stringify(prizeStore.$state))
    saved.prizeConfig.prizeList[0].id = 101
    saved.prizeConfig.currentPrizeId = 101
    prizeStore.applyRemoteState(parseConfig('prizeConfig', saved).prizeConfig)
    expect(prizeStore.getCurrentPrize.id).toBe('101')
    person.wins = [{ prizeId: '101', prizeName: prize.name, time: '' }]
    personStore.addNotPersonList([person])

    expect(personStore.getNotThisPrizePersonList).toEqual([])
  })

  it('does not roll back another winner when an old row is removed twice', () => {
    const prizes = usePrizeConfig()
    const people = usePersonConfig()
    const prize = prizes.getPrizeConfig[0]
    const person = createPerson()
    people.addNotPersonList([person])
    people.addAlreadyPersonList([person], prize)
    prize.isUsedCount = 2
    const oldRow = structuredClone(person)
    people.deletePerson(oldRow)
    people.deletePerson(oldRow)
    expect(prize.isUsedCount).toBe(1)
  })

  it('uses current history when moving a stale row back to the pool twice', () => {
    const prizes = usePrizeConfig()
    const people = usePersonConfig()
    const prize = prizes.getPrizeConfig[0]
    const person = createPerson()
    people.addNotPersonList([person])
    people.addAlreadyPersonList([person], prize)
    prize.isUsedCount = 2
    const oldRow = structuredClone(person)
    people.moveAlreadyToNot(oldRow)
    people.moveAlreadyToNot(oldRow)
    expect(prize.isUsedCount).toBe(1)
  })

  it('rolls back a still active temporary prize when its winner is removed', () => {
    const prizes = usePrizeConfig()
    const people = usePersonConfig()
    const prize = { ...JSON.parse(JSON.stringify(prizes.getPrizeConfig[0])), id: 'temporary', isUsedCount: 1 }
    prizes.setTemporaryPrize(prize)
    const person = createPerson()
    people.addNotPersonList([person])
    people.addAlreadyPersonList([person], prize)
    people.moveAlreadyToNot(person)
    expect(prizes.getTemporaryPrize.isUsedCount).toBe(0)
  })

  it('repositions every participant without removing winners or changing prize history', () => {
    const personStore = usePersonConfig()
    const prizeStore = usePrizeConfig()
    const people = Array.from({ length: 5 }, (_, index) => ({ ...createPerson(), id: index + 1, uid: `P${index + 1}` }))
    personStore.addNotPersonList(people)
    const prize = prizeStore.prizeConfig.prizeList[0]
    personStore.addAlreadyPersonList([people[2]], prize)
    prize.isUsedCount = 1
    const before = JSON.stringify(personStore.personConfig)

    personStore.updatePersonLayout(2)

    expect(personStore.getAllPersonList.map(person => person.id)).toEqual([1, 2, 3, 4, 5])
    expect(personStore.getAllPersonList.map(person => [person.x, person.y])).toEqual([[1, 1], [2, 1], [1, 2], [2, 2], [1, 3]])
    expect(personStore.getAlreadyPersonList).toHaveLength(1)
    expect(personStore.getAlreadyPersonList[0].wins.map(win => win.prizeId)).toEqual([prize.id])
    expect(prize.isUsedCount).toBe(1)
    const withoutLayout = (value: string) => JSON.parse(value, (key, item) => key === 'x' || key === 'y' ? undefined : item)
    expect(withoutLayout(JSON.stringify(personStore.personConfig))).toEqual(withoutLayout(before))
  })

  it('does not duplicate alreadyPersonList entries when a participant wins multiple all-participant prizes', () => {
    const personStore = usePersonConfig()
    const prizeStore = usePrizeConfig()
    const person = createPerson()
    personStore.addNotPersonList([person])

    personStore.addAlreadyPersonList([person], prizeStore.prizeConfig.prizeList[0])
    personStore.addAlreadyPersonList([person], prizeStore.prizeConfig.prizeList[1])

    expect(personStore.getAlreadyPersonList).toHaveLength(1)
    expect(personStore.getAlreadyPersonList[0].wins).toHaveLength(2)
  })

  it('revokes a single prize from a multi-prize winner without wiping their other prizes', () => {
    const personStore = usePersonConfig()
    const prizeStore = usePrizeConfig()
    const prizeA = prizeStore.prizeConfig.prizeList[0]
    const prizeB = prizeStore.prizeConfig.prizeList[1]
    const person = createPerson()
    personStore.addNotPersonList([person])

    prizeStore.commitRoundWin(prizeA.id, 1)
    personStore.addAlreadyPersonList([person], prizeA)
    prizeStore.commitRoundWin(prizeB.id, 1)
    personStore.addAlreadyPersonList([person], prizeB)

    personStore.moveSinglePrizeToNot(person, prizeB.id)

    expect(person.wins).toHaveLength(1)
    expect(person.wins.map(win => win.prizeId)).toEqual([prizeA.id])
    expect(prizeA.isUsedCount).toBe(1)
    expect(prizeB.isUsedCount).toBe(0)
  })

  it('clears associated winners when a prize is deleted or all prizes are reset', () => {
    const personStore = usePersonConfig()
    const prizeStore = usePrizeConfig()
    const prizeA = prizeStore.prizeConfig.prizeList[0]
    const prizeB = prizeStore.prizeConfig.prizeList[1]
    const person1 = createPerson()
    const person2 = { ...createPerson(), id: 2, uid: 'P002', name: 'Person Two' }
    personStore.addNotPersonList([person1, person2])

    personStore.addAlreadyPersonList([person1], prizeA)
    personStore.addAlreadyPersonList([person2], prizeB)

    prizeStore.deletePrizeConfig(prizeA.id)
    expect(person1.wins).toEqual([])
    expect(person2.wins).toHaveLength(1)

    prizeStore.resetDefault()
    expect(person2.wins).toHaveLength(0)
    expect(personStore.getAlreadyPersonList).toHaveLength(0)
  })

  it('records audit log entries when admins revoke or delete winners', () => {
    const personStore = usePersonConfig()
    const prizeStore = usePrizeConfig()
    const prizeA = prizeStore.prizeConfig.prizeList[0]
    const prizeB = prizeStore.prizeConfig.prizeList[1]
    const multiWinner = createPerson()
    const singleWinner = { ...createPerson(), id: 2, uid: 'P002', name: 'Single Winner' }
    const deletedWinner = { ...createPerson(), id: 3, uid: 'P003', name: 'Deleted Winner' }
    const nonWinner = { ...createPerson(), id: 4, uid: 'P004', name: 'Non Winner' }
    personStore.addNotPersonList([multiWinner, singleWinner, deletedWinner, nonWinner])

    prizeStore.commitRoundWin(prizeA.id, 3)
    personStore.addAlreadyPersonList([multiWinner, singleWinner, deletedWinner], prizeA)
    prizeStore.commitRoundWin(prizeB.id, 1)
    personStore.addAlreadyPersonList([multiWinner], prizeB)

    // Revoke single prize from multi-winner -> revoke_winner
    personStore.moveSinglePrizeToNot(multiWinner, prizeB.id)
    expect(prizeStore.getAuditLog[0].action).toBe('revoke_winner')
    expect(prizeStore.getAuditLog[0].prizeId).toBe(prizeB.id)

    // Give prizeB back, then revoke all -> revoke_all
    prizeStore.commitRoundWin(prizeB.id, 1)
    personStore.addAlreadyPersonList([multiWinner], prizeB)
    personStore.moveAlreadyToNot(multiWinner)
    expect(prizeStore.getAuditLog[0].action).toBe('revoke_all')
    expect(prizeStore.getAuditLog[0].winners).toEqual([{ uid: 'P001', name: 'Test Person' }])

    // Revoke single-prize winner via moveAlreadyToNot -> revoke_winner
    personStore.moveAlreadyToNot(singleWinner)
    expect(prizeStore.getAuditLog[0].action).toBe('revoke_winner')
    expect(prizeStore.getAuditLog[0].winners).toEqual([{ uid: 'P002', name: 'Single Winner' }])

    // Delete winner -> delete_winner; delete non-winner -> no audit log
    const countBeforeDelete = prizeStore.getAuditLog.length
    personStore.deletePerson(nonWinner)
    expect(prizeStore.getAuditLog).toHaveLength(countBeforeDelete)

    personStore.deletePerson(deletedWinner)
    expect(prizeStore.getAuditLog).toHaveLength(countBeforeDelete + 1)
    expect(prizeStore.getAuditLog[0].action).toBe('delete_winner')
    expect(prizeStore.getAuditLog[0].winners).toEqual([{ uid: 'P003', name: 'Deleted Winner' }])
  })
})
