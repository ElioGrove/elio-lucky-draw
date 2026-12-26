import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { nextTick } from 'vue'
import * as storage from '@/utils/personStorage'
import { getDefaultPersonList } from './data'
import { persistRoster, usePersonConfig } from './personConfig'
import { usePrizeConfig } from './prizeConfig'

describe('roster persistence', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.spyOn(storage, 'savePersonConfig').mockResolvedValue()
    onTestFinished(persistRoster(usePersonConfig()))
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('batches import, layout and avatar edits and skips unchanged values', async () => {
    const people = usePersonConfig()
    people.addNotPersonList(getDefaultPersonList(3))
    const person = people.getAllPersonList[2]
    const updates = [{ person, avatarRef: 'avatar:qa' }]
    people.updatePersonLayout(2)
    people.updateAvatars(updates)
    await nextTick()
    expect(storage.savePersonConfig).toHaveBeenCalledTimes(1)
    expect(person).toMatchObject({ x: 1, y: 2, avatar: 'avatar:qa' })
    people.updatePersonLayout(2)
    people.updateAvatars(updates)
    people.resetAlreadyPerson()
    await nextTick()
    expect(storage.savePersonConfig).toHaveBeenCalledTimes(1)
    people.updateAvatars([{ person, avatarRef: 'avatar:new' }])
    await nextTick()
    expect(storage.savePersonConfig).toHaveBeenCalledTimes(2)
  })

  it('reuses the ID index across results and rebuilds it for replaced or removed participants', async () => {
    const people = usePersonConfig()
    people.applyRemoteState({ allPersonList: getDefaultPersonList(2) })
    const index = people.peopleById
    const [first, second] = people.getAllPersonList
    const prize = usePrizeConfig().getCurrentPrize
    people.addAlreadyPersonList([first], prize)
    await nextTick()
    people.revokePrizeWin([first.id], prize.id)
    people.addAlreadyPersonList([second], prize)
    await nextTick()
    expect(people.peopleById).toBe(index)
    expect(storage.savePersonConfig).toHaveBeenCalledTimes(2)
    people.clearPrizeWins(prize.id)
    await nextTick()
    people.deletePerson(first)
    await nextTick()
    expect(people.peopleById.has(first.id)).toBe(false)
    expect(storage.savePersonConfig).toHaveBeenCalledTimes(4)
    people.applyRemoteState({ allPersonList: getDefaultPersonList(2) })
    await nextTick()
    expect(people.peopleById.get(first.id)).toBe(people.getAllPersonList[0])
    expect(people.peopleById.get(first.id)).not.toBe(first)
    expect(storage.savePersonConfig).toHaveBeenCalledTimes(4)
  })

  it('keeps a local change made while a storage read is pending', async () => {
    const people = usePersonConfig()
    vi.spyOn(storage, 'loadPersonConfig').mockResolvedValue({ allPersonList: getDefaultPersonList(4) })
    const hydrated = people.hydrateFromStorage()
    people.addNotPersonList(getDefaultPersonList(1))
    expect(await hydrated).toBe(false)
    expect(people.getAllPersonList).toHaveLength(1)
    expect(storage.savePersonConfig).toHaveBeenCalledTimes(1)
  })
})
