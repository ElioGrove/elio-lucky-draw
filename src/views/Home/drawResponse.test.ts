import * as TWEEN from '@tweenjs/tween.js'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import i18n from '@/locales/i18n'
import useStore from '@/store'
import { getDefaultPersonList } from '@/store/data'
import { persistRoster, usePersonConfig } from '@/store/personConfig'
import { usePrizeConfig } from '@/store/prizeConfig'
import { avatarDbStore, personDbStore } from '@/utils/mediaStore'
import { clearPersistenceIssue, persistenceIssue } from '@/utils/persistence'
import { tryAcquireDrawLockSync } from '@/utils/tabSync'
import Home from './index.vue'

const celebration = vi.hoisted(() => Object.assign(vi.fn(), { reset: vi.fn() }))
const toastOpen = vi.hoisted(() => vi.fn())
vi.mock('canvas-confetti', () => ({ default: celebration }))
vi.mock('vue-toast-notification', () => ({ useToast: () => ({ open: toastOpen }) }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))

describe('draw result responsiveness and safety', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    celebration.mockClear()
    celebration.reset.mockClear()
    toastOpen.mockClear()
    clearPersistenceIssue()
    setActivePinia(createPinia())
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function showModal() {
        this.setAttribute('open', '')
      }
    }
    if (!HTMLDialogElement.prototype.close) {
      HTMLDialogElement.prototype.close = function close() {
        this.removeAttribute('open')
        this.dispatchEvent(new Event('close'))
      }
    }
  })
  afterEach(() => {
    TWEEN.removeAll()
    clearPersistenceIssue()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })
  async function showResult() {
    const stores = useStore()
    stores.personConfig.setDefaultPersonList()
    stores.prizeConfig.selectNextAvailablePrize()
    const wrapper = mount(Home, { attachTo: document.body, global: { plugins: [i18n], stubs: { StarsBackground: true, PrizeList: true } } })
    await vi.advanceTimersByTimeAsync(2200)
    await wrapper.find('.btn-enter').trigger('click')
    await vi.advanceTimersByTimeAsync(2200)
    await wrapper.find('.btn-start').trigger('click')
    await wrapper.find('.btn-draw').trigger('click')
    await vi.advanceTimersByTimeAsync(1250)
    expect(wrapper.find('.enStop').exists()).toBe(true)
    return { wrapper, stores }
  }

  it.each([true, false])('guards delayed avatar reads during card refresh (enabled: %s)', async (enabled) => {
    const { personConfig, globalConfig } = useStore()
    globalConfig.setIsShowAvatar(enabled)
    const list = getDefaultPersonList(2)
    list[0].avatar = 'avatar:slow'
    list[0].name = 'First'
    list[1].name = 'Second'
    personConfig.addNotPersonList(list)
    let finish!: (src: string) => void
    const pending = new Promise<string>((resolve) => {
      finish = resolve
    })
    const read = vi.spyOn(avatarDbStore, 'getItem').mockReturnValue(pending)
    const wrapper = mount(Home, { attachTo: document.body, global: { plugins: [i18n], stubs: { StarsBackground: true, PrizeList: true } } })
    try {
      const cards = wrapper.findAll('.element-card')
      const first = cards.filter(card => card.get('.card-name').text() === 'First')
      // Refresh one card from the first group with the second person's data.
      const target = first.at(-1)!
      vi.mocked(Math.random).mockReturnValue((cards.indexOf(target) + 0.5) / cards.length)
      await vi.advanceTimersByTimeAsync(610)
      expect(target.get('.card-name').text()).toBe('Second')
      const late = 'data:image/png;base64,AAAA'
      finish(late)
      await vi.advanceTimersByTimeAsync(10)
      expect(read).toHaveBeenCalledTimes(enabled ? 1 : 0)
      expect(target.get('.card-name').text()).toBe('Second')
      expect(target.get('img').attributes('src')).toBe(enabled ? list[1].avatar : undefined)
      expect(first[0].get('img').attributes('src')).toBe(enabled ? late : undefined)
    }
    finally { wrapper.unmount() }
  })

  it.each(['void', 'redraw'])('rejects a stale %s confirmation after another tab replaces a winner', async (action) => {
    const { wrapper, stores } = await showResult()
    const { personConfig: people, prizeConfig: prizes } = stores
    try {
      if (action === 'void')
        await wrapper.find('.btn-cancel').trigger('click')
      else
        await wrapper.find('.lucky-element-card').trigger('click')
      const confirm = wrapper.get('dialog[open] .admin-btn-primary')

      const other = createPinia()
      const remotePeople = usePersonConfig(other)
      const remotePrizes = usePrizeConfig(other)
      remotePeople.applyRemoteState(JSON.parse(JSON.stringify(people.personConfig)))
      remotePrizes.applyRemoteState(JSON.parse(JSON.stringify(prizes.prizeConfig)))
      const prize = remotePrizes.getPrizeConfig[0]
      const replacement = remotePeople.getNotPersonList[0]
      remotePeople.moveSinglePrizeToNot(remotePeople.getAlreadyPersonList[0], prize.id)
      remotePrizes.commitRoundWin(prize.id, 1)
      remotePeople.addAlreadyPersonList([replacement], prize)
      prizes.applyRemoteState(JSON.parse(JSON.stringify(remotePrizes.prizeConfig)))
      people.applyRemoteState(JSON.parse(JSON.stringify(remotePeople.personConfig)))

      await confirm.trigger('click')
      await vi.advanceTimersByTimeAsync(800)
      expect(people.countWinnersForPrize(prize.id)).toBe(3)
      expect(prizes.getPrizeConfig[0].isUsedCount).toBe(3)
      expect(people.getAlreadyPersonList.map(p => p.uid)).toEqual(remotePeople.getAlreadyPersonList.map(p => p.uid))
      expect(prizes.getAuditLog).toHaveLength(1)
      expect(toastOpen).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning' }))
    }
    finally { wrapper.unmount() }
  })

  it('preserves the result if another tab holds the lock when continuing', async () => {
    const { wrapper, stores } = await showResult()
    const release = tryAcquireDrawLockSync()
    try {
      expect(release).toBeTypeOf('function')
      await wrapper.get('.enStop .btn-start').trigger('click')
      await vi.advanceTimersByTimeAsync(800)
      expect(wrapper.get('.btn-cancel').attributes('disabled')).toBeUndefined()
      expect(stores.prizeConfig.getCurrentPrize).toBe(stores.prizeConfig.getPrizeConfig[0])
      release?.()
      await wrapper.get('.enStop .btn-start').trigger('click')
      await vi.advanceTimersByTimeAsync(800)
      expect(stores.prizeConfig.getCurrentPrize).toBe(stores.prizeConfig.getPrizeConfig[1])
    }
    finally {
      release?.()
      wrapper.unmount()
    }
  })

  it('does not void a round while a different draw holds the lock', async () => {
    const { wrapper, stores } = await showResult()
    const release = tryAcquireDrawLockSync()
    try {
      expect(release).toBeTypeOf('function')
      await wrapper.get('.btn-cancel').trigger('click')
      await wrapper.get('dialog[open] .admin-btn-primary').trigger('click')
      await vi.advanceTimersByTimeAsync(10)
      expect(stores.personConfig.getAlreadyPersonList).toHaveLength(3)
      expect(stores.prizeConfig.getAuditLog).toHaveLength(0)
    }
    finally {
      release?.()
      wrapper.unmount()
    }
  })

  it('blocks a stale confirmation before the storage event is delivered', async () => {
    const { wrapper, stores } = await showResult()
    try {
      await wrapper.get('.btn-cancel').trigger('click')
      const remote = JSON.parse(JSON.stringify(stores.prizeConfig.$state))
      remote.prizeConfig.prizeList[0].isUsedCount--
      localStorage.setItem('prizeConfig', JSON.stringify(remote))
      await wrapper.get('dialog[open] .admin-btn-primary').trigger('click')
      await vi.advanceTimersByTimeAsync(10)
      expect(stores.personConfig.getAlreadyPersonList).toHaveLength(3)
      expect(stores.prizeConfig.getAuditLog).toHaveLength(0)
      expect(toastOpen).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning' }))
    }
    finally {
      localStorage.removeItem('prizeConfig')
      wrapper.unmount()
    }
  })

  it('keeps the draw lock through the roster write after a redraw', async () => {
    const { wrapper, stores } = await showResult()
    let finishWrite!: () => void
    const pending = new Promise<void>((resolve) => {
      finishWrite = resolve
    })
    const write = vi.spyOn(personDbStore, 'setItem').mockImplementation(async (_key, value) => {
      await pending
      return value
    })
    const unsubscribe = persistRoster(stores.personConfig)
    try {
      await wrapper.get('.lucky-element-card').trigger('click')
      await wrapper.get('dialog[open] .admin-btn-primary').trigger('click')
      await vi.advanceTimersByTimeAsync(10)
      expect(write).toHaveBeenCalledTimes(1)
      expect(tryAcquireDrawLockSync()).toBeNull()
      finishWrite()
      await vi.advanceTimersByTimeAsync(10)
      const release = tryAcquireDrawLockSync()
      expect(release).toBeTypeOf('function')
      release?.()
    }
    finally {
      finishWrite()
      unsubscribe()
      wrapper.unmount()
    }
  })

  it('commits winners immediately on reveal and records a double click on continue only once', async () => {
    const { wrapper, stores } = await showResult()
    try {
      // Winners are persisted immediately upon reveal before clicking Continue.
      expect(stores.personConfig.getAlreadyPersonList).toHaveLength(3)
      expect(stores.prizeConfig.getPrizeConfig[0].isUsedCount).toBe(3)

      const button = wrapper.find<HTMLButtonElement>('.enStop .btn-start').element
      button.click()
      button.click()
      await nextTick()
      expect(wrapper.find('[aria-busy="true"]').text()).toContain('正在准备')
      expect(stores.personConfig.getAlreadyPersonList).toHaveLength(3)
      expect(stores.prizeConfig.getPrizeConfig[0].isUsedCount).toBe(3)
      await vi.advanceTimersByTimeAsync(800)
      expect(wrapper.find('[aria-busy="true"]').exists()).toBe(false)
      expect(wrapper.find('.btn-start').text()).toBe('开始')
      expect(stores.personConfig.getAlreadyPersonList).toHaveLength(3)
    }
    finally { wrapper.unmount() }
  })

  it('requires confirmation to void a round, rolls back winners, and records an audit log entry', async () => {
    const { wrapper, stores } = await showResult()
    try {
      expect(celebration.mock.calls.filter(([options]) => options.spread === 26)).toHaveLength(1)
      expect(stores.personConfig.getAlreadyPersonList).toHaveLength(3)

      const resets = celebration.reset.mock.calls.length
      await wrapper.find('.btn-cancel').trigger('click')
      await nextTick()

      // Clicking Void Round opens confirmation without immediately reverting winners.
      expect(stores.personConfig.getAlreadyPersonList).toHaveLength(3)
      const dialog = wrapper.find('dialog[open]')
      expect(dialog.exists()).toBe(true)

      // Confirm voiding the round.
      const confirmBtn = dialog.find('.admin-btn-primary')
      await confirmBtn.trigger('click')
      await nextTick()

      expect(celebration.reset.mock.calls.length).toBe(resets + 1)
      await vi.advanceTimersByTimeAsync(800)
      expect(stores.personConfig.getAlreadyPersonList).toHaveLength(0)
      expect(stores.prizeConfig.getPrizeConfig[0].isUsedCount).toBe(0)
      expect(stores.prizeConfig.getAuditLog).toHaveLength(1)
      expect(stores.prizeConfig.getAuditLog[0].action).toBe('void_round')
      expect(stores.prizeConfig.getAuditLog[0].winners).toHaveLength(3)
      expect(wrapper.find('.btn-start').text()).toBe('开始')
    }
    finally { wrapper.unmount() }
  })

  it('does not discard results when Escape is pressed and respects dialog/input shortcut guards', async () => {
    const { wrapper, stores } = await showResult()
    const dialog = document.createElement('dialog')
    const input = document.createElement('input')
    document.body.append(dialog, input)
    const space = (repeat = false) => new KeyboardEvent('keydown', { key: ' ', keyCode: 32, bubbles: true, cancelable: true, repeat })
    const escape = () => new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true })
    try {
      // Pressing Escape (e.g. exiting fullscreen) must never discard the committed round.
      window.dispatchEvent(escape())
      await nextTick()
      expect(wrapper.find('.enStop').exists()).toBe(true)
      expect(stores.personConfig.getAlreadyPersonList).toHaveLength(3)

      window.dispatchEvent(space(true))
      input.dispatchEvent(space())
      dialog.setAttribute('open', '')
      window.dispatchEvent(space())
      await nextTick()
      expect(wrapper.find('.enStop').exists()).toBe(true)

      dialog.removeAttribute('open')
      const event = space()
      window.dispatchEvent(event)
      await nextTick()
      expect(event.defaultPrevented).toBe(true)
      expect(wrapper.find('[aria-busy="true"]').exists()).toBe(true)
      expect(stores.personConfig.getAlreadyPersonList).toHaveLength(3)
    }
    finally {
      dialog.remove()
      input.remove()
      wrapper.unmount()
    }
  })

  it('blocks starting a new draw when a persistence issue is active and guards beforeunload during results', async () => {
    const { wrapper } = await showResult()
    try {
      const unloadEvent = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(unloadEvent)
      expect(unloadEvent.defaultPrevented).toBe(true)

      // Return to ready state.
      await wrapper.find('.enStop .btn-start').trigger('click')
      await vi.advanceTimersByTimeAsync(800)
      expect(wrapper.find('.btn-start').text()).toBe('开始')

      // Trigger storage issue and verify draw is blocked.
      persistenceIssue.value = 'error.storageFull'
      await wrapper.find('.btn-start').trigger('click')
      await nextTick()
      expect(wrapper.find('.btn-draw').exists()).toBe(false)
      expect(toastOpen).toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }))
    }
    finally { wrapper.unmount() }
  })

  it('aborts committing a rolling draw when a remote roster update was deferred', async () => {
    const stores = useStore()
    stores.personConfig.setDefaultPersonList()
    stores.prizeConfig.selectNextAvailablePrize()
    const wrapper = mount(Home, { attachTo: document.body, global: { plugins: [i18n], stubs: { StarsBackground: true, PrizeList: true } } })
    try {
      await vi.advanceTimersByTimeAsync(2200)
      await wrapper.find('.btn-enter').trigger('click')
      await vi.advanceTimersByTimeAsync(2200)
      await wrapper.find('.btn-start').trigger('click')
      expect(wrapper.find('.btn-draw').exists()).toBe(true)

      stores.system.rosterSyncDeferred = true
      await wrapper.find('.btn-draw').trigger('click')
      await vi.advanceTimersByTimeAsync(800)

      expect(stores.personConfig.getAlreadyPersonList).toHaveLength(0)
      expect(stores.prizeConfig.getPrizeConfig[0].isUsedCount).toBe(0)
      expect(toastOpen).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning' }))
      expect(wrapper.find('.btn-start').exists()).toBe(true)
    }
    finally {
      stores.system.rosterSyncDeferred = false
      wrapper.unmount()
    }
  })

  it('allows clicking a winner card on stage to void and redraw a replacement with audit log', async () => {
    const { wrapper, stores } = await showResult()
    try {
      const initialWinners = stores.personConfig.getAlreadyPersonList.map(p => p.id)
      expect(initialWinners).toHaveLength(3)

      const winnerCard = wrapper.element.parentElement?.querySelector('.lucky-element-card') as HTMLElement | null
      expect(winnerCard).not.toBeNull()
      winnerCard!.click()
      await nextTick()

      const dialog = wrapper.find('dialog[open]')
      expect(dialog.exists()).toBe(true)
      await dialog.find('.admin-btn-primary').trigger('click')
      await nextTick()

      // Still 3 winners, prize count stays 3, one winner was replaced, and audit log recorded redraw_winner.
      const updatedWinners = stores.personConfig.getAlreadyPersonList.map(p => p.id)
      expect(updatedWinners).toHaveLength(3)
      expect(stores.prizeConfig.getPrizeConfig[0].isUsedCount).toBe(3)
      expect(stores.prizeConfig.getAuditLog).toHaveLength(1)
      expect(stores.prizeConfig.getAuditLog[0].action).toBe('redraw_winner')
      expect(stores.prizeConfig.getAuditLog[0].winners).toHaveLength(2)
      expect(updatedWinners).not.toEqual(initialWinners)
    }
    finally { wrapper.unmount() }
  })
})
