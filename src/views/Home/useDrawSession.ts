import type { IPersonConfig, IPrizeConfig } from '@/types/storeType'
import { shallowRef, watch } from 'vue'
import { usePersonConfig } from '@/store/personConfig'
import { resolvePrize, usePrizeConfig } from '@/store/prizeConfig'
import { sampleWithoutReplacement } from '@/utils/random'
import { getDrawCount } from '@/utils/validation'

interface Round {
  prizeId: string
  prizeName: string
  winners: IPersonConfig[]
  batchIndex: number
  usedCount: number
}

function auditWinner({ uid, name }: IPersonConfig) {
  return { uid, name }
}

// The stage owns the animations and prompts. Only this session changes round history.
export function useDrawSession(onInvalidated: () => void) {
  const people = usePersonConfig()
  const prizes = usePrizeConfig()
  const committedRound = shallowRef<Round | null>(null)
  let pending: { prize: IPrizeConfig, winners: IPersonConfig[] } | null = null

  watch([() => people.getAllPersonList, () => prizes.prizeConfig], ([list, next], [oldList, previous]) => {
    if (!committedRound.value)
      return
    if (list !== oldList || next.auditLog[0]?.id !== previous.auditLog[0]?.id
      || next.currentPrizeId !== previous.currentPrizeId
      || JSON.stringify(resolvePrize(next)) !== JSON.stringify(resolvePrize(previous))) {
      committedRound.value = null
      onInvalidated()
    }
  })

  function poolFor(prize: IPrizeConfig) {
    return prize.isAll ? people.getNotThisPrizePersonList : people.getNotPersonList
  }

  function start(prize: IPrizeConfig, pool: IPersonConfig[], count: number, capacity: number) {
    if (pending || committedRound.value || prize !== prizes.getCurrentPrize || pool !== poolFor(prize)
      || !Number.isSafeInteger(count) || count <= 0 || count > pool.length || count > getDrawCount(prize, capacity)) {
      return false
    }
    pending = { prize, winners: sampleWithoutReplacement(pool, count) }
    return true
  }

  function cancel() {
    pending = null
  }

  function commit() {
    if (!pending)
      return null
    const { prize, winners } = pending
    pending = null
    const prizeId = prize.id
    if (prize !== prizes.getCurrentPrize || prize !== prizes.findPrizeById(prizeId)
      || winners.some(p => people.peopleById.get(p.id) !== p || (prize.isAll ? p.wins.some(win => win.prizeId === prizeId) : p.wins.length > 0))) {
      return null
    }

    const committed = prizes.commitRoundWin(prize.id, winners.length)
    if (!committed)
      return null
    const { batchIndex } = committed
    people.addAlreadyPersonList(winners, prize)
    committedRound.value = { prizeId, prizeName: prize.name, winners, batchIndex, usedCount: prize.isUsedCount }
    return winners
  }

  function isCurrent(round: Round) {
    const prize = prizes.findPrizeById(round.prizeId)
    return committedRound.value === round && prize === prizes.getCurrentPrize
      && prize.isUsedCount === round.usedCount
      && round.winners.every(p => people.peopleById.get(p.id) === p && p.wins.some(win => win.prizeId === round.prizeId))
  }

  function changeWinner(round: Round, index: number, expectReplacement: boolean) {
    const target = round.winners[index]
    if (!target || !isCurrent(round))
      return null
    const prize = prizes.getCurrentPrize
    const pool = poolFor(prize)
    if (expectReplacement !== (pool.length > 0))
      return null

    // Sample before revoking so the outgoing winner cannot immediately win again.
    const [replacement] = sampleWithoutReplacement(pool, 1)
    const { prizeId, prizeName, batchIndex } = round
    const removed = people.revokePrizeWin([target.id], prizeId)
    if (!removed)
      return null
    const winners = round.winners.slice()
    if (replacement) {
      people.addAlreadyPersonList([replacement], prize)
      winners[index] = replacement
    }
    else {
      prizes.rollbackRoundWin(prizeId, removed, batchIndex)
      winners.splice(index, 1)
    }
    prizes.addAuditLog({
      action: replacement ? 'redraw_winner' : 'void_winner',
      prizeId,
      prizeName,
      winners: replacement ? [auditWinner(target), auditWinner(replacement)] : [auditWinner(target)],
    })
    committedRound.value = winners.length ? { ...round, winners, usedCount: prize.isUsedCount } : null
    return { replacement }
  }

  function voidRound(round: Round) {
    if (!isCurrent(round))
      return false
    const { prizeId, prizeName, batchIndex, winners } = round
    const removed = people.revokePrizeWin(winners.map(p => p.id), prizeId)
    prizes.rollbackRoundWin(prizeId, removed, batchIndex)
    prizes.addAuditLog({ action: 'void_round', prizeId, prizeName, winners: winners.map(auditWinner) })
    committedRound.value = null
    return true
  }

  function finalize() {
    const round = committedRound.value
    if (round && isCurrent(round) && prizes.getCurrentPrize.isUsed)
      prizes.updatePrizeConfig(prizes.getCurrentPrize)
    committedRound.value = null
  }

  return {
    committedRound,
    get pendingCount() { return pending?.winners.length ?? 0 },
    poolFor,
    start,
    cancel,
    commit,
    isCurrent,
    changeWinner,
    voidRound,
    finalize,
  }
}
