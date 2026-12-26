<script setup lang="ts">
import type { Options as ConfettiOptions } from 'canvas-confetti'
import type { IPersonConfig, IPrizeConfig } from '@/types/storeType'
import * as TWEEN from '@tweenjs/tween.js'
import confetti from 'canvas-confetti'
import { storeToRefs } from 'pinia'
import { Object3D, PerspectiveCamera, Scene, Vector3 } from 'three'
import { CSS3DObject, CSS3DRenderer } from 'three-css3d'
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js'
import { nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useToast } from 'vue-toast-notification'
import ConfirmDialog from '@/components/ConfirmDialog/index.vue'
import StarsBackground from '@/components/StarsBackground/index.vue'
import { useDrawGuard } from '@/hooks/useDrawGuard'
import { useElementPosition, useElementStyle } from '@/hooks/useElement'
import useStore from '@/store'
import { DrawStatus, isDrawLocked } from '@/store/system'
import { filterData, selectCard } from '@/utils'
import { loadAvatarCache, resolvePersonAvatar } from '@/utils/avatar'
import { rgba } from '@/utils/color'
import { escapeHtml } from '@/utils/html'
import { publicAssetUrl } from '@/utils/mediaStore'
import { persistenceIssue } from '@/utils/persistence'
import { flushPersonWrites } from '@/utils/personStorage'
import { sampleWithoutReplacement } from '@/utils/random'
import { tryAcquireDrawLock } from '@/utils/tabSync'
import { getDrawCount } from '@/utils/validation'
import PrizeList from './PrizeList.vue'

const { t } = useI18n()
const faviconUrl = publicAssetUrl('favicon.svg')
const toast = useToast()
const { editWinners, storageBlocksDraw, warn } = useDrawGuard()
const router = useRouter()
const personConfig = useStore().personConfig
const globalConfig = useStore().globalConfig
const prizeConfig = useStore().prizeConfig
const system = useStore().system

const { getAllPersonList: allPersonList, getNotPersonList: notPersonList, getNotThisPrizePersonList: notThisPrizePersonList,
} = storeToRefs(personConfig)
const { getCurrentPrize: currentPrize } = storeToRefs(prizeConfig)
const { getTopTitle: topTitle, getCardColor: cardColor, getPatternColor: patternColor, getPatternList: patternList, getTextColor: textColor, getLuckyColor: luckyColor, getCardSize: cardSize, getTextSize: textSize, getRowCount: rowCount, getBackground: homeBackground, getIsShowAvatar: isShowAvatar } = storeToRefs(globalConfig)
const tableData = ref<IPersonConfig[]>([])
const currentStatus = ref<DrawStatus>(DrawStatus.Idle)
const confirmDialog = ref<InstanceType<typeof ConfirmDialog>>()

interface CommittedRound {
  prizeId: string
  prizeName: string
  personIds: number[]
  winners: Array<{ uid: string, name: string }>
  batchIndex: number
  usedCount: number
}
const committedRound = ref<CommittedRound | null>(null)

watch(currentStatus, (status) => {
  system.setDrawStatus(status)
}, { immediate: true })
const ballRotationY = ref(0)
const containerRef = ref<HTMLElement>()
const canOperate = ref(true)
const cameraZ = ref(3000)
const animationFrameId = ref<number | null>(null)

// Three.js owns these mutable objects; avoid deep Vue proxies in every frame.
const scene = shallowRef<Scene | null>(null)
const camera = shallowRef<PerspectiveCamera | null>(null)
const renderer = shallowRef<CSS3DRenderer | null>(null)
const controls = shallowRef<TrackballControls | null>(null)
const objects = shallowRef<CSS3DObject[]>([])
interface TargetType {
  table: Object3D[]
  sphere: Object3D[]
}
const targets: TargetType = {
  table: [],
  sphere: [],
}

const luckyTargets = ref<IPersonConfig[]>([])
const luckyCardList = ref<number[]>([])

const intervalTimer = ref<ReturnType<typeof setInterval> | null>(null)
const confettiFrameIds = new Set<number>()
const avatarCache = new Map<string, string>()
let disposed = false
let controlsActive = false
let releaseDrawLock: (() => void) | null = null
let acquiringDrawLock = false

function releaseActiveDrawLock() {
  if (releaseDrawLock) {
    const release = releaseDrawLock
    releaseDrawLock = null
    release()
  }
}
// 填充数据，填满七行
function initTableData() {
  if (allPersonList.value.length <= 0) {
    return
  }
  const totalCount = rowCount.value * 7
  // Only copy the visible cards, even when the imported roster is very large.
  tableData.value = filterData(Array.from({ length: totalCount }, (_, index) => ({
    ...allPersonList.value[index % allPersonList.value.length],
  })), rowCount.value)
}
function init() {
  const fieldOfView = 40
  const width = window.innerWidth
  const height = window.innerHeight * 0.9
  const aspect = width / height
  const nearPlane = 1
  const farPlane = 10000
  const container = containerRef.value

  scene.value = new Scene()
  camera.value = new PerspectiveCamera(fieldOfView, aspect, nearPlane, farPlane)
  camera.value.position.z = cameraZ.value
  renderer.value = new CSS3DRenderer()
  renderer.value.setSize(width, height)
  renderer.value.domElement.style.position = 'absolute'
  // 垂直居中
  renderer.value.domElement.style.paddingTop = '50px'
  renderer.value.domElement.style.top = '50%'
  renderer.value.domElement.style.left = '50%'
  renderer.value.domElement.style.transform = 'translate(-50%, -50%)'
  container!.appendChild(renderer.value.domElement)

  controls.value = new TrackballControls(camera.value, renderer.value.domElement)
  controls.value.rotateSpeed = 1
  controls.value.staticMoving = true
  controls.value.minDistance = 500
  controls.value.maxDistance = 6000
  controls.value.addEventListener('change', render)
  controls.value.addEventListener('start', handleControlsStart)
  controls.value.addEventListener('end', handleControlsEnd)

  const tableLen = tableData.value.length
  for (let i = 0; i < tableLen; i++) {
    let element: HTMLElement = document.createElement('div')
    element.className = 'element-card'

    const number = document.createElement('div')
    number.className = 'card-id'
    number.textContent = tableData.value[i].uid
    if (isShowAvatar.value)
      number.style.display = 'none'
    element.appendChild(number)

    const symbol = document.createElement('div')
    symbol.className = 'card-name'
    symbol.textContent = tableData.value[i].name
    if (isShowAvatar.value)
      symbol.className = 'card-name card-avatar-name'
    element.appendChild(symbol)

    const detail = document.createElement('div')
    detail.className = 'card-detail'
    // 避免 innerHTML，防止未来导入数据导致 XSS 风险
    detail.textContent = ''
    if (tableData.value[i].department) {
      detail.append(document.createTextNode(tableData.value[i].department))
    }
    if (tableData.value[i].department && tableData.value[i].identity) {
      detail.append(document.createElement('br'))
    }
    if (tableData.value[i].identity) {
      detail.append(document.createTextNode(tableData.value[i].identity))
    }
    if (isShowAvatar.value)
      detail.style.display = 'none'
    element.appendChild(detail)

    const avatar = document.createElement('img')
    avatar.className = 'card-avatar'
    if (isShowAvatar.value) {
      const resolved = resolvePersonAvatar(tableData.value[i], avatarCache)
      if (resolved)
        avatar.src = resolved
    }
    avatar.alt = 'avatar'
    avatar.style.width = '140px'
    avatar.style.height = '140px'
    if (!isShowAvatar.value)
      avatar.style.display = 'none'
    element.appendChild(avatar)

    element = useElementStyle(element, tableData.value[i], i, patternList.value, patternColor.value, cardColor.value, cardSize.value, textSize.value, 'default', avatarCache)
    const object = new CSS3DObject(element)
    object.position.x = Math.random() * 4000 - 2000
    object.position.y = Math.random() * 4000 - 2000
    object.position.z = Math.random() * 4000 - 2000
    scene.value.add(object)

    objects.value.push(object)
  }

  createTableVertices()
  createSphereVertices()

  function createTableVertices() {
    const tableLen = tableData.value.length

    for (let i = 0; i < tableLen; i++) {
      const object = new Object3D()

      object.position.x = tableData.value[i].x * (cardSize.value.width + 40) - rowCount.value * 90
      object.position.y = -tableData.value[i].y * (cardSize.value.height + 20) + 1000
      object.position.z = 0

      targets.table.push(object)
    }
  }

  function createSphereVertices() {
    let i = 0
    const objLength = objects.value.length
    const vector = new Vector3()

    for (; i < objLength; ++i) {
      const phi = Math.acos(-1 + (2 * i) / objLength)
      const theta = Math.sqrt(objLength * Math.PI) * phi
      const object = new Object3D()

      object.position.x = 800 * Math.cos(theta) * Math.sin(phi)
      object.position.y = 800 * Math.sin(theta) * Math.sin(phi)
      object.position.z = -800 * Math.cos(phi)

      // rotation object

      vector.copy(object.position).multiplyScalar(2)
      object.lookAt(vector)
      targets.sphere.push(object)
    }
  }
  window.addEventListener('resize', onWindowResize, false)
  transform(targets.table, 1000)
  render()
}

function transform(targets: Object3D[], duration: number) {
  TWEEN.removeAll()
  // Restore winner card styles once, rather than from every card's callback.
  for (const cardIndex of luckyCardList.value) {
    const item = objects.value[cardIndex]
    useElementStyle(item.element, {} as IPersonConfig, cardIndex, patternList.value, patternColor.value, cardColor.value, cardSize.value, textSize.value, 'sphere')
  }
  luckyTargets.value = []
  luckyCardList.value = []
  if (intervalTimer.value) {
    clearInterval(intervalTimer.value)
    intervalTimer.value = null
    randomBallData('sphere')
  }

  return new Promise((resolve) => {
    const objLength = objects.value.length
    for (let i = 0; i < objLength; ++i) {
      const object = objects.value[i]
      const target = targets[i]
      new TWEEN.Tween(object.position)
        .to({ x: target.position.x, y: target.position.y, z: target.position.z }, Math.random() * duration + duration)
        .easing(TWEEN.Easing.Exponential.InOut)
        .start()

      new TWEEN.Tween(object.rotation)
        .to({ x: target.rotation.x, y: target.rotation.y, z: target.rotation.z }, Math.random() * duration + duration)
        .easing(TWEEN.Easing.Exponential.InOut)
        .start()
    }

    // Wait for all position/rotation transitions; rendering happens once per frame.
    new TWEEN.Tween({})
      .to({}, duration * 2)
      .start()
      .onComplete(() => {
        resolve('')
      })
    ensureAnimating()
  })
}
function repositionWinnerCards() {
  if (luckyCardList.value.length === 0)
    return
  const windowSize = { width: window.innerWidth, height: window.innerHeight }
  const totalLuckyCount = luckyCardList.value.length
  luckyCardList.value.forEach((cardIndex, index) => {
    const item = objects.value[cardIndex]
    if (!item)
      return
    const { xTable, yTable } = useElementPosition(
      totalLuckyCount,
      { width: cardSize.value.width * 2, height: cardSize.value.height * 2 },
      windowSize,
      index,
    )
    item.position.set(xTable, yTable, 1000)
  })
}
function onWindowResize() {
  if (!camera.value || !renderer.value)
    return
  const width = window.innerWidth
  const height = window.innerHeight * 0.9
  camera.value.aspect = width / height
  camera.value.updateProjectionMatrix()

  renderer.value.setSize(width, height)
  if (currentStatus.value === DrawStatus.Result) {
    repositionWinnerCards()
  }
  render()
}

function handleControlsStart() {
  controlsActive = true
  ensureAnimating()
}

function handleControlsEnd() {
  controlsActive = false
  controls.value?.update()
}

function ensureAnimating() {
  if (disposed || animationFrameId.value !== null) {
    return
  }
  animationFrameId.value = requestAnimationFrame(animation)
}

/**
 * [animation update active tweens && controls on demand]
 */
function animation() {
  animationFrameId.value = null
  if (disposed) {
    return
  }
  const hasTweens = TWEEN.getAll().length > 0
  TWEEN.update()
  if (hasTweens) {
    render()
  }
  if (controls.value && controlsActive) {
    controls.value.update()
  }
  if (TWEEN.getAll().length > 0 || controlsActive) {
    animationFrameId.value = requestAnimationFrame(animation)
  }
}

// // 旋转的动画
function rollBall(rotateY: number, duration: number) {
  TWEEN.removeAll()

  return new Promise((resolve) => {
    if (!scene.value) {
      resolve('')
      return
    }
    scene.value.rotation.y = 0
    ballRotationY.value = Math.PI * rotateY * 1000
    const rotateObj = new TWEEN.Tween(scene.value.rotation)
    rotateObj
      .to(
        {
          // x: Math.PI * rotateX * 1000,
          x: 0,
          y: ballRotationY.value,
          // z: Math.PI * rotateZ * 1000
          z: 0,
        },
        duration * 1000,
      )
      .start()
      .onStop(() => {
        resolve('')
      })
      .onComplete(() => {
        resolve('')
      })
    ensureAnimating()
  })
}
// 将视野转回正面
function resetCamera() {
  if (!camera.value)
    return
  const activeCamera = camera.value
  new TWEEN.Tween(activeCamera.position)
    .to(
      {
        x: 0,
        y: 0,
        z: 3000,
      },
      1000,
    )
    .start()
    .onComplete(() => {
      new TWEEN.Tween(activeCamera.rotation)
        .to(
          {
            x: 0,
            y: 0,
            z: 0,
          },
          1000,
        )
        .start()
        .onComplete(() => {
          // camera.value.lookAt(scene.value.position)
          activeCamera.position.y = 0
          activeCamera.position.x = 0
          activeCamera.position.z = 3000
          activeCamera.rotation.x = 0
          activeCamera.rotation.y = 0
          activeCamera.rotation.z = -0
          controls.value?.reset()
        })
      ensureAnimating()
    })
  ensureAnimating()
}

function render() {
  if (renderer.value && scene.value && camera.value) {
    renderer.value.render(scene.value, camera.value)
  }
}
async function enterLottery() {
  if (!canOperate.value || currentStatus.value !== DrawStatus.Idle || objects.value.length === 0) {
    return
  }
  await prepareLottery(1000)
}

async function prepareLottery(duration: number) {
  canOperate.value = false
  currentStatus.value = DrawStatus.Resetting
  stopConfetti()
  if (!intervalTimer.value) {
    randomBallData()
  }
  if (patternList.value.length) {
    for (let i = 0; i < patternList.value.length; i++) {
      if (objects.value[patternList.value[i] - 1]) {
        objects.value[patternList.value[i] - 1].element.style.backgroundColor = rgba(cardColor.value, Math.random() * 0.5 + 0.25)
      }
    }
  }
  await transform(targets.sphere, duration)
  if (disposed) {
    return
  }
  currentStatus.value = DrawStatus.Ready
  canOperate.value = true
  rollBall(0.1, 2000)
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
  if (prize !== currentPrize.value || count > getDrawCount(prize, objects.value.length)
    || pool !== (prize.isAll ? notThisPrizePersonList.value : notPersonList.value)) {
    release()
    warn('drawDataChanged')
    return
  }
  releaseDrawLock = release
  luckyTargets.value = sampleWithoutReplacement(pool, count)
  toast.open({
    message: escapeHtml(t('error.startDraw', { prizeName: prize.name, leftover: count })),
    type: 'default',
    position: 'top-right',
    duration: 8000,
  })
  currentStatus.value = DrawStatus.Rolling
  rollBall(10, 3000)
}
// 开始抽奖
function startLottery() {
  if (!canOperate.value || currentStatus.value !== DrawStatus.Ready || storageBlocksDraw())
    return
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
  const drawCount = getDrawCount(currentPrize.value, objects.value.length)
  if (drawCount <= 0) {
    toast.open({ message: t('error.invalidDraw'), type: 'warning', position: 'top-right' })
    return
  }
  const prize = currentPrize.value
  const pool = prize.isAll ? notThisPrizePersonList.value : notPersonList.value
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

function bindWinnerCardRedraw(element: HTMLElement, cardIndex: number) {
  element.title = t('tooltip.clickCardToRedraw')
  element.onclick = () => {
    const slotIndex = luckyCardList.value.indexOf(cardIndex)
    if (slotIndex !== -1)
      handleWinnerCardClick(slotIndex)
  }
}

// Replacing a store during cross-tab sync detaches the displayed result.
// An open confirmation must also recheck live winner identities under the lock.
watch([allPersonList, () => prizeConfig.prizeConfig], ([people, prizes], [previousPeople, previousPrizes]) => {
  if (!committedRound.value)
    return
  if (people !== previousPeople || prizes.auditLog[0]?.id !== previousPrizes.auditLog[0]?.id
    || JSON.stringify(prizes.currentPrize) !== JSON.stringify(previousPrizes.currentPrize)) {
    committedRound.value = null
    warn('drawDataChanged')
  }
})

function canEditRound(round: CommittedRound) {
  const prize = prizeConfig.findPrizeById(round.prizeId)
  return currentStatus.value === DrawStatus.Result && canOperate.value && committedRound.value === round
    && prize === currentPrize.value && prize.isUsedCount === round.usedCount
    && round.personIds.every((id, index) => {
      const winner = luckyTargets.value[index]
      return winner?.id === id && winner.uid === round.winners[index].uid
        && allPersonList.value.includes(winner) && winner.prizeId.includes(round.prizeId)
    })
}

function handleWinnerCardClick(slotIndex: number) {
  if (!canOperate.value || currentStatus.value !== DrawStatus.Result || !committedRound.value || storageBlocksDraw())
    return
  const round = committedRound.value
  const target = luckyTargets.value[slotIndex]
  const cardIndex = luckyCardList.value[slotIndex]
  if (!target || cardIndex === undefined)
    return
  const prize = prizeConfig.findPrizeById(round.prizeId)
  if (!prize)
    return

  const hasReplacement = (prize.isAll ? notThisPrizePersonList.value : notPersonList.value).length > 0

  confirmDialog.value?.open(
    hasReplacement
      ? t('dialog.redrawWinnerConfirm', { name: target.name, prize: round.prizeName })
      : t('dialog.voidSingleWinnerConfirm', { name: target.name, prize: round.prizeName }),
    () => editWinners(() => canEditRound(round) && luckyTargets.value[slotIndex] === target, () => {
      const nextPool = prize.isAll ? notThisPrizePersonList.value : notPersonList.value
      if (hasReplacement !== (nextPool.length > 0)) {
        warn('drawDataChanged')
        return
      }
      const [replacement] = sampleWithoutReplacement(nextPool, 1)
      const removed = personConfig.revokePrizeWin([target.id], round.prizeId)
      if (!removed)
        return
      if (replacement) {
        personConfig.addAlreadyPersonList([replacement], prize)
        luckyTargets.value[slotIndex] = replacement
        round.personIds[slotIndex] = replacement.id
        round.winners[slotIndex] = { uid: replacement.uid, name: replacement.name }
        prizeConfig.addAuditLog({
          action: 'redraw_winner',
          prizeId: round.prizeId,
          prizeName: round.prizeName,
          winners: [
            { uid: target.uid, name: target.name },
            { uid: replacement.uid, name: replacement.name },
          ],
        })
        const item = objects.value[cardIndex]
        if (item) {
          item.element = useElementStyle(
            item.element,
            replacement,
            cardIndex,
            patternList.value,
            patternColor.value,
            luckyColor.value,
            { width: cardSize.value.width * 2, height: cardSize.value.height * 2 },
            textSize.value * 2,
            'lucky',
            avatarCache,
          )
          bindWinnerCardRedraw(item.element, cardIndex)
          item.rotation.y = Math.PI
          new TWEEN.Tween(item.rotation)
            .to({ x: 0, y: 0, z: 0 }, 500)
            .easing(TWEEN.Easing.Exponential.Out)
            .start()
          ensureAnimating()
        }
      }
      else {
        prizeConfig.rollbackRoundWin(round.prizeId, removed, round.batchIndex)
        prizeConfig.addAuditLog({
          action: 'void_winner',
          prizeId: round.prizeId,
          prizeName: round.prizeName,
          winners: [{ uid: target.uid, name: target.name }],
        })
        const removedItem = objects.value[cardIndex]
        if (removedItem) {
          useElementStyle(
            removedItem.element,
            {} as IPersonConfig,
            cardIndex,
            patternList.value,
            patternColor.value,
            cardColor.value,
            cardSize.value,
            textSize.value,
            'sphere',
            avatarCache,
          )
          const sphereTarget = targets.sphere[cardIndex]
          if (sphereTarget) {
            removedItem.position.copy(sphereTarget.position)
            removedItem.rotation.copy(sphereTarget.rotation)
          }
        }
        luckyTargets.value.splice(slotIndex, 1)
        luckyCardList.value.splice(slotIndex, 1)
        round.personIds.splice(slotIndex, 1)
        round.winners.splice(slotIndex, 1)
        round.usedCount -= removed
        if (luckyCardList.value.length === 0) {
          committedRound.value = null
          void prepareLottery(350)
        }
        else {
          repositionWinnerCards()
          render()
        }
      }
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
  rollBall(0, 1)

  if (!releaseDrawLock || storageBlocksDraw()) {
    releaseActiveDrawLock()
    await prepareLottery(350)
    return
  }
  // Allocate every card before committing so display slots and winners cannot diverge.
  const cards: number[] = []
  for (let index = 0; index < luckyTargets.value.length; index++) {
    const card = selectCard(cards, objects.value.length)
    if (card === null) {
      releaseActiveDrawLock()
      toast.open({ message: t('error.invalidDraw'), type: 'warning', position: 'top-right' })
      await prepareLottery(350)
      return
    }
    cards.push(card)
  }
  luckyCardList.value = cards

  // Commit winners immediately upon reveal so refresh/crash/accidental exit cannot lose results.
  const activePrize = currentPrize.value
  const drawnPeople = [...luckyTargets.value]
  const drawnCount = drawnPeople.length
  const { batchIndex } = prizeConfig.commitRoundWin(activePrize.id, drawnCount)
  personConfig.addAlreadyPersonList(drawnPeople, activePrize)
  committedRound.value = {
    prizeId: String(activePrize.id),
    prizeName: activePrize.name,
    personIds: drawnPeople.map(p => p.id),
    winners: drawnPeople.map(p => ({ uid: p.uid, name: p.name })),
    batchIndex,
    usedCount: activePrize.isUsedCount,
  }

  const windowSize = { width: window.innerWidth, height: window.innerHeight }
  const revealPromises: Promise<void>[] = []
  let celebrationFired = false

  luckyTargets.value.forEach((person: IPersonConfig, index: number) => {
    const cardIndex = cards[index]
    const totalLuckyCount = luckyTargets.value.length
    const item = objects.value[cardIndex]
    const { xTable, yTable } = useElementPosition(totalLuckyCount, { width: cardSize.value.width * 2, height: cardSize.value.height * 2 }, windowSize, index)
    revealPromises.push(new Promise<void>((resolve) => {
      new TWEEN.Tween(item.position)
        .to({
          x: xTable,
          y: yTable,
          z: 1000,
        }, 1200)
        .easing(TWEEN.Easing.Exponential.InOut)
        .onStart(() => {
          item.element = useElementStyle(item.element, person, cardIndex, patternList.value, patternColor.value, luckyColor.value, { width: cardSize.value.width * 2, height: cardSize.value.height * 2 }, textSize.value * 2, 'lucky', avatarCache)
          bindWinnerCardRedraw(item.element, cardIndex)
        })
        .onComplete(() => resolve())
        .onStop(() => resolve())
        .start()
    }))
    revealPromises.push(new Promise<void>((resolve) => {
      new TWEEN.Tween(item.rotation)
        .to({
          x: 0,
          y: 0,
          z: 0,
        }, 900)
        .easing(TWEEN.Easing.Exponential.InOut)
        .onComplete(() => {
          if (!celebrationFired && index === luckyTargets.value.length - 1) {
            celebrationFired = true
            confettiFire()
            resetCamera()
          }
          resolve()
        })
        .onStop(() => resolve())
        .start()
    }))
  })
  ensureAnimating()

  await Promise.all([
    Promise.all(revealPromises),
    nextTick().then(() => flushPersonWrites()),
  ])
  releaseActiveDrawLock()
  if (!disposed) {
    canOperate.value = true
    currentStatus.value = DrawStatus.Result
  }
}
function finalizeCommittedPrize() {
  const round = committedRound.value
  if (!round)
    return
  const prize = prizeConfig.findPrizeById(round.prizeId)
  if (prize?.isUsed) {
    prizeConfig.updatePrizeConfig(prize)
  }
  committedRound.value = null
}
// 继续
async function continueLottery() {
  if (!canOperate.value || currentStatus.value !== DrawStatus.Result) {
    return
  }
  canOperate.value = false
  currentStatus.value = DrawStatus.Resetting
  finalizeCommittedPrize()
  await prepareLottery(350)
}
function voidCurrentRound() {
  if (!canOperate.value || currentStatus.value !== DrawStatus.Result || !committedRound.value)
    return
  const round = committedRound.value
  confirmDialog.value?.open(
    t('dialog.voidRound', { prize: round.prizeName, count: round.personIds.length }),
    () => editWinners(() => canEditRound(round), () => {
      const removed = personConfig.revokePrizeWin(round.personIds, round.prizeId)
      prizeConfig.rollbackRoundWin(round.prizeId, removed, round.batchIndex)
      prizeConfig.addAuditLog({
        action: 'void_round',
        prizeId: round.prizeId,
        prizeName: round.prizeName,
        winners: round.winners,
      })
      committedRound.value = null
      void prepareLottery(350)
    }),
    { title: t('dialog.voidRoundTitle'), confirmText: t('button.voidRound'), variant: 'warning' },
  )
}
function stopConfetti() {
  confettiFrameIds.forEach(frameId => cancelAnimationFrame(frameId))
  confettiFrameIds.clear()
  confetti.reset()
}
// 庆祝动画
function confettiFire() {
  const duration = 3 * 1000
  const end = Date.now() + duration;
  (function frame() {
    // launch a few confetti from the left edge
    confetti({
      particleCount: 2,
      angle: 60,
      spread: 55,
      origin: { x: 0 },
    })
    // and launch a few from the right edge
    confetti({
      particleCount: 2,
      angle: 120,
      spread: 55,
      origin: { x: 1 },
    })

    // keep going until we are out of time
    if (Date.now() < end) {
      const frameId = requestAnimationFrame(() => {
        confettiFrameIds.delete(frameId)
        frame()
      })
      confettiFrameIds.add(frameId)
    }
  }())
  centerFire(0.25, {
    spread: 26,
    startVelocity: 55,
  })
  centerFire(0.2, {
    spread: 60,
  })
  centerFire(0.35, {
    spread: 100,
    decay: 0.91,
    scalar: 0.8,
  })
  centerFire(0.1, {
    spread: 120,
    startVelocity: 25,
    decay: 0.92,
    scalar: 1.2,
  })
  centerFire(0.1, {
    spread: 120,
    startVelocity: 45,
  })
}
function centerFire(particleRatio: number, opts: ConfettiOptions) {
  const count = 200
  confetti({
    origin: { y: 0.7 },
    ...opts,
    particleCount: Math.floor(count * particleRatio),
  })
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
// 随机替换数据
function randomBallData(mod: 'default' | 'sphere' = 'default') {
  if (allPersonList.value.length === 0 || tableData.value.length === 0) {
    return
  }
  intervalTimer.value = setInterval(() => {
    if (allPersonList.value.length === 0 || tableData.value.length === 0) {
      return
    }
    // 产生随机数数组
    const indexLength = 4
    const cardRandomIndexArr: number[] = []
    const personRandomIndexArr: number[] = []
    for (let i = 0; i < indexLength; i++) {
      // 解决随机元素概率过于不均等问题
      const randomCardIndex = Math.floor(Math.random() * tableData.value.length)
      const randomPersonIndex = Math.floor(Math.random() * allPersonList.value.length)
      if (luckyCardList.value.includes(randomCardIndex)) {
        continue
      }
      cardRandomIndexArr.push(randomCardIndex)
      personRandomIndexArr.push(randomPersonIndex)
    }
    for (let i = 0; i < cardRandomIndexArr.length; i++) {
      if (!objects.value[cardRandomIndexArr[i]]) {
        continue
      }
      objects.value[cardRandomIndexArr[i]].element = useElementStyle(objects.value[cardRandomIndexArr[i]].element, allPersonList.value[personRandomIndexArr[i]], cardRandomIndexArr[i], patternList.value, patternColor.value, cardColor.value, { width: cardSize.value.width, height: cardSize.value.height }, textSize.value, mod, avatarCache)
    }
  }, 600)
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

function cleanup() {
  disposed = true
  releaseActiveDrawLock()
  stopConfetti()
  // 停止所有Tween动画
  TWEEN.removeAll()

  // 清理动画循环
  if (animationFrameId.value !== null) {
    cancelAnimationFrame(animationFrameId.value)
    animationFrameId.value = null
  }
  //   animationRunning.value = false
  if (intervalTimer.value !== null) {
    clearInterval(intervalTimer.value)
    intervalTimer.value = null
  }
  scene.value?.clear()

  if (objects.value) {
    objects.value.forEach((object) => {
      if (object.element) {
        object.element.remove()
      }
    })
    objects.value = []
  }

  if (controls.value) {
    controls.value.removeEventListener('change', render)
    controls.value.removeEventListener('start', handleControlsStart)
    controls.value.removeEventListener('end', handleControlsEnd)
    controls.value.dispose()
  }
  if (renderer.value?.domElement) {
    renderer.value.domElement.remove()
  }
  //   移除所有事件监听
  window.removeEventListener('resize', onWindowResize)
  scene.value = null
  camera.value = null
  renderer.value = null
  controls.value = null
}
onMounted(() => {
  initTableData()
  init()
  containerRef.value!.style.color = textColor.value
  randomBallData()
  window.addEventListener('keydown', listenKeyboard)
  window.addEventListener('beforeunload', handleBeforeUnload)
  window.addEventListener('pagehide', releaseActiveDrawLock)
  if (!isShowAvatar.value)
    return
  void loadAvatarCache().then((loaded) => {
    if (disposed || loaded.size === 0)
      return
    loaded.forEach((value, key) => avatarCache.set(key, value))
    if (!isShowAvatar.value)
      return
    objects.value.forEach((item, idx) => {
      const person = tableData.value[idx]
      const avatarEl = item.element.children[3] as HTMLImageElement | undefined
      if (person && avatarEl) {
        avatarEl.src = resolvePersonAvatar(person, avatarCache)
      }
    })
  })
})
onUnmounted(() => {
  finalizeCommittedPrize()
  system.setDrawStatus(DrawStatus.Idle)
  cleanup()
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
        v-if="tableData.length <= 0" class="cursor-pointer btn btn-outline btn-secondary btn-lg"
        @click="router.push('/config/person/all')"
      >
        {{ t('button.noInfoAndImport') }}
      </button>
      <button
        v-if="tableData.length <= 0" class="cursor-pointer btn btn-outline btn-secondary btn-lg"
        @click="setDefaultPersonList"
      >
        {{ t('button.useDefault') }}
      </button>
    </div>
  </div>
  <div id="container" ref="containerRef" class="3dContainer">
    <!-- 选中菜单结构 start -->
    <div id="menu">
      <div v-if="currentStatus === DrawStatus.Idle && tableData.length > 0" class="start">
        <button class="btn-start btn-enter" :disabled="!canOperate" @click="enterLottery">
          <strong>{{ t('button.enterLottery') }}</strong>
          <div class="container-stars">
            <div class="stars" />
          </div>
          <div class="glow">
            <div class="circle" />
            <div class="circle" />
          </div>
        </button>
      </div>

      <button v-if="currentStatus === DrawStatus.Resetting" class="btn btn-primary gap-2" disabled aria-busy="true">
        <span class="loading loading-spinner loading-sm" />
        {{ t('button.preparingLottery') }}
      </button>

      <div v-if="currentStatus === DrawStatus.Ready" class="start">
        <button class="btn-start" @click="startLottery">
          <strong>{{ t('button.start') }}</strong>
          <div class="container-stars">
            <div class="stars" />
          </div>

          <div class="glow">
            <div class="circle" />
            <div class="circle" />
          </div>
        </button>
      </div>

      <div v-if="currentStatus === DrawStatus.Rolling" class="start">
        <button class="btn-start btn-draw" @click="stopLottery">
          <strong>{{ t('button.selectLucky') }}</strong>
          <div class="container-stars">
            <div class="stars" />
          </div>
          <div class="glow">
            <div class="circle" />
            <div class="circle" />
          </div>
        </button>
      </div>

      <div v-if="currentStatus === DrawStatus.Result" class="flex justify-center gap-6 enStop">
        <div class="start">
          <button class="btn-start" @click="continueLottery">
            <strong>{{ t('button.continue') }}</strong>
            <div class="container-stars">
              <div class="stars" />
            </div>

            <div class="glow">
              <div class="circle" />
              <div class="circle" />
            </div>
          </button>
        </div>

        <div class="start">
          <button class="btn-cancel" :disabled="!committedRound" @click="voidCurrentRound">
            <strong>{{ t('button.voidRound') }}</strong>
            <div class="container-stars">
              <div class="stars" />
            </div>

            <div class="glow">
              <div class="circle" />
              <div class="circle" />
            </div>
          </button>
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

.btn-start {
    cursor: pointer;
    display: flex;
    justify-content: center;
    align-items: center;
    width: 13rem;
    overflow: hidden;
    height: 3rem;
    background-size: 300% 300%;
    backdrop-filter: blur(1rem);
    border-radius: 5rem;
    transition: 0.5s;
    animation: gradient_301 5s ease infinite;
    border: double 4px transparent;
    background-image: linear-gradient(#212121, #212121), linear-gradient(137.48deg, #ffdb3b 10%, #FE53BB 45%, #8F51EA 67%, #0044ff 87%);
    background-origin: border-box;
    background-clip: content-box, border-box;
    -webkit-animation: pulsate-fwd 1.2s ease-in-out infinite both;
    animation: pulsate-fwd 1.2s ease-in-out infinite both;
}

.btn-cancel {
    cursor: pointer;
    display: flex;
    justify-content: center;
    align-items: center;
    width: 13rem;
    overflow: hidden;
    height: 3rem;
    background-size: 300% 300%;
    backdrop-filter: blur(1rem);
    border-radius: 5rem;
    transition: 0.5s;
    animation: gradient_301 5s ease infinite;
    border: double 4px transparent;
    background-image: linear-gradient(#212121, #212121), linear-gradient(137.48deg, #ffdb3b 10%, #FE53BB 45%, #8F51EA 67%, #0044ff 87%);
    background-origin: border-box;
    background-clip: content-box, border-box;
}

.container-stars {
    position: absolute;
    z-index: -1;
    width: 100%;
    height: 100%;
    overflow: hidden;
    transition: 0.5s;
    backdrop-filter: blur(1rem);
    border-radius: 5rem;
}

strong {
    z-index: 2;
    font-family: 'Avalors Personal Use';
    font-size: 12px;
    letter-spacing: 5px;
    color: #FFFFFF;
    text-shadow: 0 0 4px white;
}

.glow {
    position: absolute;
    display: flex;
    width: 12rem;
}

.circle {
    width: 100%;
    height: 30px;
    filter: blur(2rem);
    animation: pulse_3011 4s infinite;
    z-index: -1;
}

.circle:nth-of-type(1) {
    background: rgba(254, 83, 186, 0.636);
}

.circle:nth-of-type(2) {
    background: rgba(142, 81, 234, 0.704);
}

.btn-start:hover .container-stars {
    z-index: 1;
    background-color: #212121;
}

.btn-start:hover {
    transform: scale(1.1)
}

.btn-start:active {
    border: double 4px #FE53BB;
    background-origin: border-box;
    background-clip: content-box, border-box;
    animation: none;
}

.btn-start:active .circle {
    background: #FE53BB;
}

.stars {
    position: relative;
    background: transparent;
    width: 200rem;
    height: 200rem;
}

.stars::after {
    content: "";
    position: absolute;
    top: -10rem;
    left: -100rem;
    width: 100%;
    height: 100%;
    animation: animStarRotate 90s linear infinite;
}

.stars::after {
    background-image: radial-gradient(#ffffff 1px, transparent 1%);
    background-size: 50px 50px;
}

.stars::before {
    content: "";
    position: absolute;
    top: 0;
    left: -50%;
    width: 170%;
    height: 500%;
    animation: animStar 60s linear infinite;
}

.stars::before {
    background-image: radial-gradient(#ffffff 1px, transparent 1%);
    background-size: 50px 50px;
    opacity: 0.5;
}

@keyframes animStar {
    from {
        transform: translateY(0);
    }

    to {
        transform: translateY(-135rem);
    }
}

@keyframes animStarRotate {
    from {
        transform: rotate(360deg);
    }

    to {
        transform: rotate(0);
    }
}

@keyframes gradient_301 {
    0% {
        background-position: 0% 50%;
    }

    50% {
        background-position: 100% 50%;
    }

    100% {
        background-position: 0% 50%;
    }
}

@keyframes pulse_3011 {
    0% {
        transform: scale(0.75);
        box-shadow: 0 0 0 0 rgba(0, 0, 0, 0.7);
    }

    70% {
        transform: scale(1);
        box-shadow: 0 0 0 10px rgba(0, 0, 0, 0);
    }

    100% {
        transform: scale(0.75);
        box-shadow: 0 0 0 0 rgba(0, 0, 0, 0);
    }
}

// 按钮动画
@-webkit-keyframes pulsate-fwd {
    0% {
        -webkit-transform: scale(1);
        transform: scale(1);
    }

    50% {
        -webkit-transform: scale(1.1);
        transform: scale(1.1);
    }

    100% {
        -webkit-transform: scale(1);
        transform: scale(1);
    }
}

@keyframes pulsate-fwd {
    0% {
        -webkit-transform: scale(1);
        transform: scale(1);
    }

    50% {
        -webkit-transform: scale(1.2);
        transform: scale(1.2);
    }

    100% {
        -webkit-transform: scale(1);
        transform: scale(1);
    }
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
