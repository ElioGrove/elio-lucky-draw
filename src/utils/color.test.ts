import { describe, expect, it } from 'vitest'
import { colorInputHex, hexToRgba, isHex, isRgbOrRgba, replaceColorRgb, rgba } from './color'

describe('color conversion helpers', () => {
  it('keeps legacy alpha values when picking another color', () => {
    expect(colorInputHex('#0f8')).toBe('#00ff88')
    expect(colorInputHex('rgba(1, 2, 255, 0.2)')).toBe('#0102ff')
    expect(replaceColorRgb('#abcdef70', '#ffffff')).toBe('#ffffff70')
    expect(replaceColorRgb('rgba(1, 2, 255, 0)', '#ff0000')).toBe('rgba(255,0,0,0)')
  })

  it('supports 3-digit and 6-digit hex and preserves zero opacity', () => {
    expect(isHex('#fff')).toBe(true)
    expect(isHex('#ff00aa')).toBe(true)
    expect(isHex('not-a-color')).toBe(false)
    expect(hexToRgba('#0f8')).toEqual({ r: 0, g: 255, b: 136 })
    expect(rgba('#0f8', 0)).toBe('rgba(0,255,136,0)')
    expect(rgba('#ff0000', 0.5)).toBe('rgba(255,0,0,0.5)')
  })

  it('parses rgb/rgba and falls back safely on malformed input', () => {
    expect(isRgbOrRgba('rgb(10, 20, 30)')).toBe(true)
    expect(rgba('rgb(10, 20, 30)', 0.25)).toBe('rgba(10,20,30,0.25)')
    expect(rgba('invalid-color', 0.5)).toBe('rgba(255,255,255,0.5)')
    expect(rgba('', 0.5)).toBe('rgba(255,255,255,0.5)')
  })
})
