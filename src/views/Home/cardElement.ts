import type { IPersonConfig } from '@/types/storeType'
import { resolvePersonAvatar } from '@/utils/avatar'
import { rgba } from '@/utils/color'

interface CardStyle {
  color: string
  size: { width: number, height: number }
  textSize: number
  highlight?: string
  winner?: boolean
}

export function createCard(showAvatar: boolean) {
  const element = document.createElement('div')
  const id = document.createElement('div')
  id.className = 'card-id'
  const name = document.createElement('div')
  name.className = showAvatar ? 'card-name card-avatar-name' : 'card-name'
  const detail = document.createElement('div')
  detail.className = 'card-detail'
  const avatar = document.createElement('img')
  avatar.className = 'card-avatar'
  avatar.alt = ''
  if (showAvatar) {
    id.style.display = 'none'
    detail.style.display = 'none'
  }
  else {
    avatar.style.display = 'none'
  }
  element.append(id, name, detail, avatar)
  return element
}

export function applyCardStyle(element: HTMLElement, options: CardStyle) {
  const { color: cardColor, size: cardSize, textSize, highlight, winner } = options
  const opacity = winner ? 0.8 : highlight ? Math.random() * 0.2 + 0.8 : Math.random() * 0.5 + 0.25
  element.style.backgroundColor = rgba(highlight ?? cardColor, opacity)
  element.style.border = `1px solid ${rgba(cardColor, 0.25)}`
  element.style.boxShadow = `0 0 12px ${rgba(cardColor, 0.5)}`
  element.style.width = `${cardSize.width}px`
  element.style.height = `${cardSize.height}px`
  if (winner) {
    element.className = 'lucky-element-card'
    element.style.cursor = 'pointer'
    // Otherwise TrackballControls captures the pointer and takes the card's click.
    element.onpointerdown = event => event.stopPropagation()
  }
  else {
    element.className = 'element-card'
    element.style.cursor = ''
    element.title = ''
    element.onpointerdown = null
    element.onclick = null
  }
  // Replace handlers instead of accumulating listeners on every draw/style update.
  element.onmouseenter = (ev: MouseEvent) => {
    const target = ev.target as HTMLElement
    target.style.border = `1px solid ${rgba(cardColor, 0.75)}`
    target.style.boxShadow = `0 0 12px ${rgba(cardColor, 0.75)}`
  }
  element.onmouseleave = (ev: MouseEvent) => {
    const target = ev.target as HTMLElement
    target.style.border = `1px solid ${rgba(cardColor, 0.25)}`
    target.style.boxShadow = `0 0 12px ${rgba(cardColor, 0.5)}`
  }
  const [id, name, detail] = Array.from(element.children) as HTMLElement[]
  id.style.fontSize = detail.style.fontSize = `${textSize * 0.5}px`
  name.style.fontSize = `${textSize}px`
  name.style.lineHeight = `${textSize * 3}px`
  name.style.textShadow = `0 0 12px ${rgba(cardColor, 0.95)}`
}

export function updateCardContent(element: HTMLElement, person: IPersonConfig, cache?: ReadonlyMap<string, string>) {
  const [id, name, detail, avatar] = Array.from(element.children)
  name.textContent = person.name
  if ((avatar as HTMLImageElement).style.display !== 'none') {
    const src = resolvePersonAvatar(person, cache)
    if (src && avatar.getAttribute('src') !== src)
      avatar.setAttribute('src', src)
    else if (!src)
      avatar.removeAttribute('src')
    return
  }
  id.textContent = person.uid
  detail.textContent = person.department ?? ''
  if (person.department && person.identity)
    detail.append(document.createElement('br'))
  if (person.identity)
    detail.append(document.createTextNode(person.identity))
}

export function winnerPosition(totalCount: number, cardSize: { width: number, height: number }, windowSize: { width: number, height: number }, cardIndex: number) {
  let xTable = 0
  let yTable = 0
  const centerPosition = {
    x: 0,
    y: windowSize.height / 2 - cardSize.height / 2,
  }
  // 有一行为偶数的特殊数量
  const specialPosition = [2, 4, 7, 9]
  // 不包含特殊值的 和 分两行中第一行为奇数值的
  if (!specialPosition.includes(totalCount) || (totalCount > 5 && cardIndex < 5)) {
    const index = cardIndex % 5
    if (index === 0) {
      xTable = centerPosition.x
      yTable = centerPosition.y - Math.floor(cardIndex / 5) * (cardSize.height + 60)
    }
    else {
      xTable = index % 2 === 0 ? Math.ceil(index / 2) * (cardSize.width + 100) : -Math.ceil(index / 2) * (cardSize.width + 100)
      yTable = centerPosition.y - Math.floor(cardIndex / 5) * (cardSize.height + 60)
    }
  }
  else {
    const index = cardIndex % 5
    if (index === 0) {
      xTable = centerPosition.x + (cardSize.width + 100) / 2
      yTable = centerPosition.y - Math.floor(cardIndex / 5) * (cardSize.height + 60)
    }
    else {
      xTable = index % 2 === 0 ? Math.ceil(index / 2) * (cardSize.width + 100) + (cardSize.width + 100) / 2 : -(Math.ceil(index / 2) * (cardSize.width + 100)) + (cardSize.width + 100) / 2
      yTable = centerPosition.y - Math.floor(cardIndex / 5) * (cardSize.height + 60)
    }
  }
  return { xTable, yTable }
}
