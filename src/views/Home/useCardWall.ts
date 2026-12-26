import type { TemplateRef } from 'vue'
import type { IPersonConfig } from '@/types/storeType'
import { Easing, Group, Tween } from '@tweenjs/tween.js'
import { Object3D, PerspectiveCamera, Scene, Vector3 } from 'three'
import { CSS3DObject, CSS3DRenderer } from 'three-css3d'
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js'
import { onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useGlobalConfig } from '@/store/globalConfig'
import { usePersonConfig } from '@/store/personConfig'
import { selectCard } from '@/utils'
import { getStoredAvatarKey } from '@/utils/avatar'
import { rgba } from '@/utils/color'
import { avatarDbStore } from '@/utils/mediaStore'
import { applyCardStyle, createCard, updateCardContent, winnerPosition } from './cardElement'
import { useConfetti } from './useConfetti'

export function useCardWall(containerRef: TemplateRef<HTMLElement>, onWinnerClick: (slot: number) => void) {
  const { t } = useI18n()
  const config = useGlobalConfig()
  const people = usePersonConfig()
  const { confettiFire, stopConfetti } = useConfetti()
  const cardCount = ref(0)
  const scene = new Scene()
  const camera = new PerspectiveCamera(40, 1, 1, 10000)
  const tweens = new Group()
  const cards: CSS3DObject[] = []
  const sphere: Object3D[] = []
  const winnerCards: number[] = []
  let renderer: CSS3DRenderer
  let controls: TrackballControls
  let controlsActive = false
  let disposed = false
  let frame: number | undefined
  let resizeFrame: number | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  let showingResults = false

  const avatars = new Map<string, string>()
  const loading = new Map<string, Promise<string | null>>()
  const displayed = new WeakMap<HTMLElement, IPersonConfig>()

  function showPerson(element: HTMLElement, person: IPersonConfig) {
    displayed.set(element, person)
    updateCardContent(element, person, avatars)
    if (!config.getIsShowAvatar)
      return
    const key = getStoredAvatarKey(person.avatar)
    if (!key || avatars.has(key))
      return
    // Only read avatars that reach the wall. Repeated slots share one pending read.
    let request = loading.get(key)
    if (!request) {
      request = avatarDbStore.getItem<string>(key).catch(() => null).finally(() => loading.delete(key))
      loading.set(key, request)
    }
    void request.then((src) => {
      if (disposed || !src)
        return
      if (!avatars.has(key) && avatars.size >= cards.length)
        avatars.delete(avatars.keys().next().value!)
      avatars.set(key, src)
      // A slow read must never overwrite a newly revealed winner.
      if (displayed.get(element) === person)
        updateCardContent(element, person, avatars)
    })
  }

  function refreshCards() {
    const list = people.getAllPersonList
    if (!list.length || !cards.length)
      return
    // Decorative rotation only. Winner and winning slot selection use secure sampling.
    for (let i = 0; i < 4; i++) {
      const index = Math.floor(Math.random() * cards.length)
      if (!winnerCards.includes(index))
        showPerson(cards[index].element, list[Math.floor(Math.random() * list.length)])
    }
  }

  function render() {
    renderer.render(scene, camera)
  }

  function scheduleFrame() {
    if (!disposed && frame === undefined)
      frame = requestAnimationFrame(animate)
  }

  function animate() {
    frame = undefined
    if (tweens.getAll().length) {
      tweens.update()
      render()
    }
    if (controlsActive)
      controls.update()
    if (controlsActive || tweens.getAll().length)
      scheduleFrame()
  }

  function handleStart() {
    controlsActive = true
    scheduleFrame()
  }

  function handleEnd() {
    controlsActive = false
    controls.update()
  }

  function resize() {
    resizeFrame = undefined
    const height = window.innerHeight * 0.9
    camera.aspect = window.innerWidth / height
    camera.updateProjectionMatrix()
    renderer.setSize(window.innerWidth, height)
    controls.handleResize()
    if (showingResults)
      repositionWinners()
    render()
  }

  function queueResize() {
    if (resizeFrame === undefined)
      resizeFrame = requestAnimationFrame(resize)
  }

  function normalStyle(element: HTMLElement, highlight?: string) {
    applyCardStyle(element, { color: config.getCardColor, size: config.getCardSize, textSize: config.getTextSize, highlight })
  }

  function buildCards() {
    const table: Object3D[] = []
    const list = people.getAllPersonList
    if (!list.length)
      return table
    const columns = config.getRowCount
    const total = columns * 7
    const { width, height } = config.getCardSize
    const pattern = new Set(config.getPatternList)
    const direction = new Vector3()
    for (let index = 0; index < total; index++) {
      const element = createCard(config.getIsShowAvatar)
      normalStyle(element, pattern.has(index + 1) ? config.getPatternColor : undefined)
      showPerson(element, list[index % list.length])
      const card = new CSS3DObject(element)
      card.position.random().multiplyScalar(4000).subScalar(2000)
      cards.push(card)
      scene.add(card)

      const cell = new Object3D()
      cell.position.set((index % columns + 1) * (width + 40) - columns * 90, 1000 - (Math.floor(index / columns) + 1) * (height + 20), 0)
      table.push(cell)

      const phi = Math.acos(-1 + 2 * index / total)
      const theta = Math.sqrt(total * Math.PI) * phi
      const target = new Object3D()
      target.position.set(800 * Math.cos(theta) * Math.sin(phi), 800 * Math.sin(theta) * Math.sin(phi), -800 * Math.cos(phi))
      target.lookAt(direction.copy(target.position).multiplyScalar(2))
      sphere.push(target)
    }
    cardCount.value = total
    return table
  }

  function stopTweens() {
    for (const tween of tweens.getAll())
      tween.stop()
  }

  function transform(targets: Object3D[], duration: number) {
    stopTweens()
    cards.forEach((card, index) => {
      const target = targets[index]
      new Tween(card.position, tweens).to(target.position, duration * (1 + Math.random())).easing(Easing.Exponential.InOut).start()
      new Tween(card.rotation, tweens).to({ x: target.rotation.x, y: target.rotation.y, z: target.rotation.z }, duration * (1 + Math.random())).easing(Easing.Exponential.InOut).start()
    })
    return new Promise<void>((resolve) => {
      new Tween({}, tweens).to({}, duration * 2).onComplete(() => resolve()).onStop(() => resolve()).start()
      scheduleFrame()
    })
  }

  function rollBall(turns: number, seconds: number) {
    stopTweens()
    scene.rotation.y = 0
    new Tween(scene.rotation, tweens).to({ x: 0, y: Math.PI * turns * 1000, z: 0 }, seconds * 1000).start()
    scheduleFrame()
  }

  async function prepare(duration: number) {
    showingResults = false
    stopConfetti()
    for (const index of winnerCards)
      normalStyle(cards[index].element)
    winnerCards.length = 0
    for (const position of config.getPatternList) {
      const card = cards[position - 1]
      if (card)
        card.element.style.backgroundColor = rgba(config.getCardColor, Math.random() * 0.5 + 0.25)
    }
    await transform(sphere, duration)
    if (!disposed)
      rollBall(0.1, 2000)
  }

  function resetCamera() {
    new Tween(camera.position, tweens).to({ x: 0, y: 0, z: 3000 }, 1000).onComplete(() => {
      new Tween(camera.rotation, tweens).to({ x: 0, y: 0, z: 0 }, 1000).onComplete(() => controls.reset()).start()
    }).start()
  }

  function winnerSize() {
    const { width, height } = config.getCardSize
    return { width: width * 2, height: height * 2 }
  }

  function position(slot: number) {
    const { xTable, yTable } = winnerPosition(winnerCards.length, winnerSize(), { width: window.innerWidth, height: window.innerHeight }, slot)
    return { x: xTable, y: yTable, z: 1000 }
  }

  function repositionWinners() {
    winnerCards.forEach((index, slot) => {
      const { x, y, z } = position(slot)
      cards[index].position.set(x, y, z)
    })
  }

  function reserve(count: number) {
    for (let i = 0; i < count; i++) {
      const index = selectCard(winnerCards, cards.length)
      if (index === null)
        return false
      winnerCards.push(index)
    }
    return true
  }

  async function reveal(winners: IPersonConfig[]) {
    rollBall(0, 1)
    const animations = winners.map((person, slot) => new Promise<void>((resolve) => {
      const index = winnerCards[slot]
      const card = cards[index]
      new Tween(card.position, tweens).to(position(slot), 1200).easing(Easing.Exponential.InOut).onStart(() => {
        applyCardStyle(card.element, { color: config.getLuckyColor, size: winnerSize(), textSize: config.getTextSize * 2, winner: true })
        showPerson(card.element, person)
        card.element.title = t('tooltip.clickCardToRedraw')
        card.element.onclick = () => onWinnerClick(winnerCards.indexOf(index))
      }).onComplete(() => resolve()).onStop(() => resolve()).start()
      new Tween(card.rotation, tweens).to({ x: 0, y: 0, z: 0 }, 900).easing(Easing.Exponential.InOut).onComplete(() => {
        if (slot === winners.length - 1) {
          confettiFire()
          resetCamera()
        }
      }).start()
    }))
    await Promise.all(animations)
    if (!disposed) {
      showingResults = true
      repositionWinners()
      render()
    }
  }

  function updateWinner(slot: number, replacement?: IPersonConfig) {
    const index = winnerCards[slot]
    const card = cards[index]
    if (replacement) {
      showPerson(card.element, replacement)
      card.rotation.y = Math.PI
      new Tween(card.rotation, tweens).to({ x: 0, y: 0, z: 0 }, 500).easing(Easing.Exponential.Out).start()
      scheduleFrame()
    }
    else {
      normalStyle(card.element)
      card.position.copy(sphere[index].position)
      card.rotation.copy(sphere[index].rotation)
      winnerCards.splice(slot, 1)
      repositionWinners()
      render()
    }
  }

  onMounted(() => {
    camera.position.z = 3000
    renderer = new CSS3DRenderer()
    Object.assign(renderer.domElement.style, { position: 'absolute', paddingTop: '50px', top: '50%', left: '50%', transform: 'translate(-50%, -50%)' })
    containerRef.value!.appendChild(renderer.domElement)
    controls = new TrackballControls(camera, renderer.domElement)
    controls.staticMoving = true
    controls.minDistance = 500
    controls.maxDistance = 6000
    controls.addEventListener('change', render)
    controls.addEventListener('start', handleStart)
    controls.addEventListener('end', handleEnd)
    const table = buildCards()
    resize()
    window.addEventListener('resize', queueResize)
    if (cards.length) {
      void transform(table, 1000)
      timer = setInterval(refreshCards, 600)
    }
  })

  onUnmounted(() => {
    disposed = true
    stopConfetti()
    stopTweens()
    if (frame !== undefined)
      cancelAnimationFrame(frame)
    if (resizeFrame !== undefined)
      cancelAnimationFrame(resizeFrame)
    clearInterval(timer)
    window.removeEventListener('resize', queueResize)
    controls.removeEventListener('change', render)
    controls.removeEventListener('start', handleStart)
    controls.removeEventListener('end', handleEnd)
    controls.dispose()
    scene.clear()
    renderer.domElement.remove()
  })

  return { cardCount, prepare, rollBall, reserve, reveal, updateWinner }
}
