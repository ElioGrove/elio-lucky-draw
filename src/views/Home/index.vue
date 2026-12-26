<script setup lang="ts">
import type { IPersonConfig, IPrizeConfig } from '@/types/storeType'
import { storeToRefs } from 'pinia'
import { computed, nextTick, onMounted, onUnmounted, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useToast } from 'vue-toast-notification'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import StarsBackground from '@/components/StarsBackground/index.vue'
import { useDrawGuard } from '@/hooks/useDrawGuard'
import useStore from '@/store'
import { DrawStatus, isDrawLocked } from '@/store/system'
import { escapeHtml } from '@/utils/html'
import { displayAssetUrl } from '@/utils/mediaStore'
import { persistenceIssue } from '@/utils/persistence'
import { flushPersonWrites } from '@/utils/personStorage'
import { tryAcquireDrawLock } from '@/utils/tabSync'
import { getDrawCount, isDrawablePrize } from '@/utils/validation'
import PrizeList from './PrizeList.vue'
import StarButton from './StarButton.vue'
import { useCardWall } from './useCardWall'
import { useDrawSession } from './useDrawSession'

const { t } = useI18n()
const faviconUrl = displayAssetUrl('favicon.svg')
const toast = useToast()
const { editWinners, storageBlocksDraw, warn } = useDrawGuard()
const router = useRouter()

const { personConfig, globalConfig, prizeConfig, system } = useStore()
const { getCurrentPrize: currentPrize } = storeToRefs(prizeConfig)
// A second tab must be able to inspect a finished round without advancing it.
// After a reload only an explicit host action may resume the event.
const needsAdvance = computed(() => !isDrawablePrize(currentPrize.value)
  && (prizeConfig.getTemporaryPrize.isShow || prizeConfig.getPrizeConfig.some(isDrawablePrize)))
const { getTopTitle: topTitle, getTextColor: textColor, getTextSize: textSize, getBackground: homeBackground } = storeToRefs(globalConfig)
const currentStatus = ref<DrawStatus>(DrawStatus.Idle)
const confirmDialog = ref<InstanceType<typeof ConfirmDialog>>()
const canOperate = ref(true)
const session = useDrawSession(() => warn('drawDataChanged'))
const { committedRound } = session
const containerRef = useTemplateRef<HTMLElement>('containerRef')
const wall = useCardWall(containerRef, handleWinnerCardClick)
const { cardCount } = wall
let disposed = false
let releaseDrawLock: (() => void) | null = null
let acquiringDrawLock = false

watch(currentStatus, (status) => {
  system.setDrawStatus(status)
}, { immediate: true })

function releaseActiveDrawLock() {
  if (releaseDrawLock) {
    const release = releaseDrawLock
    releaseDrawLock = null
    release()
  }
}
async function resumeEvent() {
  const prize = currentPrize.value
  const status = currentStatus.value
  canOperate.value = false
  try {
    await editWinners(
      () => currentStatus.value === status && currentPrize.value === prize && needsAdvance.value,
      () => prizeConfig.selectNextAvailablePrize(true),
    )
  }
  finally {
    canOperate.value = true
  }
}

async function enterLottery() {
  if (!canOperate.value || currentStatus.value !== DrawStatus.Idle || cardCount.value === 0) {
    return
  }
  if (needsAdvance.value) {
    await resumeEvent()
    if (disposed || needsAdvance.value)
      return
  }
  await prepareLottery(1000)
}

async function prepareLottery(duration: number) {
  canOperate.value = false
  currentStatus.value = DrawStatus.Resetting
  session.cancel()
  await wall.prepare(duration)
  if (!disposed) {
    currentStatus.value = DrawStatus.Ready
    canOperate.value = true
  }
}

async function beginDraw(count: number, prize: IPrizeConfig, pool: IPersonConfig[]) {
  if (acquiringDrawLock)
    return
  acquiringDrawLock = true
  const release = await tryAcquireDrawLock()
  acquiringDrawLock = false
  if (!release) {
    warn('drawLockedByOtherTab')
    return
  }
  if (disposed || currentStatus.value !== DrawStatus.Ready || !canOperate.value || storageBlocksDraw()) {
    release()
    return
  }
  // The roster or prize can change while waiting for a dialog or a Web Lock.
  if (!session.start(prize, pool, count, cardCount.value)) {
    release()
    warn('drawDataChanged')
    return
  }
  releaseDrawLock = release
  toast.open({
    message: escapeHtml(t('error.startDraw', { prizeName: prize.name, leftover: count })),
    type: 'default',
    position: 'top-right',
    duration: 8000,
  })
  currentStatus.value = DrawStatus.Rolling
  wall.rollBall(10, 3000)
}
// 开始抽奖
function startLottery() {
  if (!canOperate.value || currentStatus.value !== DrawStatus.Ready || storageBlocksDraw())
    return
  if (needsAdvance.value) {
    void resumeEvent()
    return
  }
  // 验证是否已抽完全部奖项
  if (!currentPrize.value?.isShow || currentPrize.value.isUsed) {
    toast.open({
      message: t('error.personIsAllDone'),
      type: 'warning',
      position: 'top-right',
      duration: 10000,
    })

    return
  }
  const drawCount = getDrawCount(currentPrize.value, cardCount.value)
  if (drawCount <= 0) {
    toast.open({ message: t('error.invalidDraw'), type: 'warning', position: 'top-right' })
    return
  }
  const prize = currentPrize.value
  const pool = session.poolFor(prize)
  if (pool.length <= 0) {
    toast.open({
      message: t('error.personNotEnough'),
      type: 'warning',
      position: 'top-right',
      duration: 10000,
    })
    return
  }
  // 本轮所需人数不足时，询问操作员是否直接抽取剩余可用人数
  if (pool.length < drawCount) {
    const available = pool.length
    confirmDialog.value?.open(
      t('dialog.partialDrawConfirm', { available, planned: drawCount }),
      () => beginDraw(available, prize, pool),
      { title: t('dialog.partialDrawTitle'), confirmText: t('button.drawRemaining', { count: available }), variant: 'warning' },
    )
    return
  }
  void beginDraw(drawCount, prize, pool)
}

function canEditRound(round: NonNullable<typeof committedRound.value>) {
  return currentStatus.value === DrawStatus.Result && canOperate.value && session.isCurrent(round)
}

function handleWinnerCardClick(slot: number) {
  const round = committedRound.value
  const target = round?.winners[slot]
  if (!round || !target || !canEditRound(round) || storageBlocksDraw())
    return
  const hasReplacement = session.poolFor(currentPrize.value).length > 0
  confirmDialog.value?.open(
    hasReplacement
      ? t('dialog.redrawWinnerConfirm', { name: target.name, prize: round.prizeName })
      : t('dialog.voidSingleWinnerConfirm', { name: target.name, prize: round.prizeName }),
    () => editWinners(() => canEditRound(round), () => {
      const result = session.changeWinner(round, slot, hasReplacement)
      if (!result) {
        warn('drawDataChanged')
        return
      }
      wall.updateWinner(slot, result.replacement)
      if (!committedRound.value)
        void prepareLottery(350)
    }),
    {
      title: hasReplacement ? t('dialog.redrawWinnerTitle') : t('dialog.voidSingleWinnerTitle'),
      confirmText: hasReplacement ? t('button.redrawWinner') : t('button.voidSingleWinner'),
      variant: 'warning',
    },
  )
}

async function stopLottery() {
  if (!canOperate.value || currentStatus.value !== DrawStatus.Rolling) {
    return
  }
  canOperate.value = false

  if (!releaseDrawLock || storageBlocksDraw()) {
    releaseActiveDrawLock()
    await prepareLottery(350)
    return
  }
  // Reserve every visual slot before committing, then hold the lock through both writes.
  const winners = wall.reserve(session.pendingCount) && session.commit()
  if (!winners) {
    releaseActiveDrawLock()
    warn('drawDataChanged')
    await prepareLottery(350)
    return
  }
  try {
    await Promise.all([wall.reveal(winners), nextTick().then(() => flushPersonWrites())])
  }
  finally {
    releaseActiveDrawLock()
  }
  if (!disposed) {
    canOperate.value = true
    currentStatus.value = DrawStatus.Result
  }
}

async function continueLottery() {
  if (!canOperate.value || currentStatus.value !== DrawStatus.Result) {
    return
  }
  canOperate.value = false
  currentStatus.value = DrawStatus.Resetting
  const round = committedRound.value
  if (round && currentPrize.value.isUsed) {
    await editWinners(() => session.isCurrent(round), session.finalize)
    if (disposed)
      return
    if (committedRound.value) {
      // Another tab holds the lock. Keep the result available for a retry.
      currentStatus.value = DrawStatus.Result
      canOperate.value = true
      return
    }
  }
  else {
    session.finalize()
  }
  await prepareLottery(350)
}
function voidCurrentRound() {
  if (!canOperate.value || currentStatus.value !== DrawStatus.Result || !committedRound.value)
    return
  const round = committedRound.value
  confirmDialog.value?.open(
    t('dialog.voidRound', { prize: round.prizeName, count: round.winners.length }),
    () => editWinners(() => canEditRound(round), () => {
      if (session.voidRound(round))
        void prepareLottery(350)
    }),
    { title: t('dialog.voidRoundTitle'), confirmText: t('button.voidRound'), variant: 'warning' },
  )
}
async function setDefaultPersonList() {
  personConfig.setDefaultPersonList()
  personConfig.updatePersonLayout(globalConfig.getRowCount)
  prizeConfig.resetDrawProgress()
  // Pinia schedules the roster subscription before the next Vue tick.
  await nextTick()
  await flushPersonWrites()
  if (!disposed && !persistenceIssue.value)
    window.location.reload()
}
// 监听键盘
function listenKeyboard(e: KeyboardEvent) {
  const isSpace = e.code === 'Space' || e.key === ' '
  // Let forms, dialogs and focused controls handle their own keyboard actions.
  if (e.defaultPrevented || e.repeat || document.querySelector('dialog[open]')
    || (isSpace && e.target instanceof Element && e.target.closest('input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"])'))) {
    return
  }
  if (!isSpace) {
    return
  }
  e.preventDefault()
  switch (currentStatus.value) {
    case DrawStatus.Idle:
      enterLottery()
      break
    case DrawStatus.Ready:
      startLottery()
      break
    case DrawStatus.Rolling:
      stopLottery()
      break
    case DrawStatus.Result:
      continueLottery()
      break
    default:
      break
  }
}

function handleBeforeUnload(e: BeforeUnloadEvent) {
  if (isDrawLocked(currentStatus.value)) {
    e.preventDefault()
    e.returnValue = ''
  }
}

onMounted(() => {
  window.addEventListener('keydown', listenKeyboard)
  window.addEventListener('beforeunload', handleBeforeUnload)
  window.addEventListener('pagehide', releaseActiveDrawLock)
})
onUnmounted(() => {
  disposed = true
  session.cancel()
  system.setDrawStatus(DrawStatus.Idle)
  releaseActiveDrawLock()
  window.removeEventListener('keydown', listenKeyboard)
  window.removeEventListener('beforeunload', handleBeforeUnload)
  window.removeEventListener('pagehide', releaseActiveDrawLock)
})
</script>

<template>
  <div class="absolute z-10 flex flex-col items-center justify-center -translate-x-1/2 left-1/2">
    <h2
      class="pt-12 m-0 mb-12 font-mono tracking-wide text-center leading-12 header-title flex items-center justify-center gap-3"
      :style="{ fontSize: `${textSize * 1.5}px`, color: textColor }"
    >
      <img :src="faviconUrl" alt="Luck" class="w-12 h-12">
      {{ topTitle }}
    </h2>
    <div class="flex gap-3">
      <button
        v-if="cardCount <= 0" class="cursor-pointer btn btn-outline btn-secondary btn-lg"
        @click="router.push('/config/person/all')"
      >
        {{ t('button.noInfoAndImport') }}
      </button>
      <button
        v-if="cardCount <= 0" class="cursor-pointer btn btn-outline btn-secondary btn-lg"
        @click="setDefaultPersonList"
      >
        {{ t('button.useDefault') }}
      </button>
    </div>
  </div>
  <div id="container" ref="containerRef" class="3dContainer" :class="{ 'showing-results': currentStatus === DrawStatus.Result }" :style="{ color: textColor }">
    <!-- 选中菜单结构 start -->
    <div id="menu">
      <div v-if="currentStatus === DrawStatus.Idle && cardCount > 0" class="start">
        <StarButton class="btn-start btn-enter" :disabled="!canOperate" @click="enterLottery">
          {{ needsAdvance ? t('button.continue') : t('button.enterLottery') }}
        </StarButton>
      </div>

      <button v-if="currentStatus === DrawStatus.Resetting" class="btn btn-primary gap-2" disabled aria-busy="true">
        <span class="loading loading-spinner loading-sm" />
        {{ t('button.preparingLottery') }}
      </button>

      <div v-if="currentStatus === DrawStatus.Ready" class="start">
        <StarButton class="btn-start" @click="startLottery">
          {{ needsAdvance ? t('button.continue') : t('button.start') }}
        </StarButton>
      </div>

      <div v-if="currentStatus === DrawStatus.Rolling" class="start">
        <StarButton class="btn-start btn-draw" @click="stopLottery">
          {{ t('button.selectLucky') }}
        </StarButton>
      </div>

      <div v-if="currentStatus === DrawStatus.Result" class="flex justify-center gap-6 enStop">
        <div class="start">
          <StarButton class="btn-start" @click="continueLottery">
            {{ t('button.continue') }}
          </StarButton>
        </div>

        <div class="start">
          <StarButton class="btn-cancel" :disabled="!committedRound" @click="voidCurrentRound">
            {{ t('button.voidRound') }}
          </StarButton>
        </div>
      </div>
    </div>
    <!-- end -->
  </div>
  <StarsBackground :home-background="homeBackground" />
  <PrizeList class="absolute left-0 top-32" :inert="isDrawLocked(currentStatus)" />
  <ConfirmDialog ref="confirmDialog" data-theme="light" />
</template>

<style scoped lang="scss">
#menu {
    position: absolute;
    z-index: 100;
    width: 100%;
    bottom: 50px;
    text-align: center;
    margin: 0 auto;
    font-size: 32px;
}

.header-title {
    -webkit-animation: tracking-in-expand-fwd 0.8s cubic-bezier(0.215, 0.610, 0.355, 1.000) both;
    animation: tracking-in-expand-fwd 0.8s cubic-bezier(0.215, 0.610, 0.355, 1.000) both;
}

.start {
    // 居中
    display: flex;
    justify-content: center;
}

@-webkit-keyframes tracking-in-expand-fwd {
    0% {
        letter-spacing: -0.5em;
        -webkit-transform: translateZ(-700px);
        transform: translateZ(-700px);
        opacity: 0;
    }

    40% {
        opacity: 0.6;
    }

    100% {
        -webkit-transform: translateZ(0);
        transform: translateZ(0);
        opacity: 1;
    }
}

@keyframes tracking-in-expand-fwd {
    0% {
        letter-spacing: -0.5em;
        -webkit-transform: translateZ(-700px);
        transform: translateZ(-700px);
        opacity: 0;
    }

    40% {
        opacity: 0.6;
    }

    100% {
        -webkit-transform: translateZ(0);
        transform: translateZ(0);
        opacity: 1;
    }
}
</style>
