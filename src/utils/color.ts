const HEX_COLOR_RE = /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i
const RGB_COLOR_RE = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i

// 判断颜色是否rgb或者rgba
export function isRgbOrRgba(color: string) {
  return typeof color === 'string' && RGB_COLOR_RE.test(color.trim())
}

// 判断是否hex形式
export function isHex(color: string) {
  return typeof color === 'string' && HEX_COLOR_RE.test(color.trim())
}

// 把hex颜色转成rgb数值类型
export function hexToRgba(hex: string) {
  const normalized = hex.trim().replace(/^#/, '')
  const expanded = normalized.length === 3
    ? normalized.split('').map(ch => ch + ch).join('')
    : normalized
  if (expanded.length < 6) {
    return { r: 255, g: 255, b: 255 }
  }
  const r = Number.parseInt(expanded.slice(0, 2), 16)
  const g = Number.parseInt(expanded.slice(2, 4), 16)
  const b = Number.parseInt(expanded.slice(4, 6), 16)
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return { r: 255, g: 255, b: 255 }
  }
  return { r, g, b }
}

// 把rgb字符串转化成r g b数值
export function rgbToRgba(rgb: string) {
  const match = typeof rgb === 'string' ? rgb.trim().match(RGB_COLOR_RE) : null
  if (!match) {
    return { r: 255, g: 255, b: 255 }
  }
  return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]) }
}

// 组成rgb颜色添加透明度
export function rgba(color: string, opacity: number) {
  const alpha = typeof opacity === 'number' && Number.isFinite(opacity)
    ? Math.max(0, Math.min(1, opacity))
    : 1
  const { r, g, b } = isHex(color) ? hexToRgba(color) : rgbToRgba(color)
  return `rgba(${r},${g},${b},${alpha})`
}

// Native color inputs require six hex digits. Keep any alpha in the saved value.
export function colorInputHex(value: string) {
  const { r, g, b } = isHex(value) ? hexToRgba(value) : rgbToRgba(value)
  return `#${[r, g, b].map(channel => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0')).join('')}`
}

export function replaceColorRgb(value: string, hex: string) {
  const color = value.trim()
  if (isHex(color) && color.length === 9)
    return hex + color.slice(7)
  const alpha = color.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/i)
  return alpha ? rgba(hex, Number(alpha[1])) : hex
}
