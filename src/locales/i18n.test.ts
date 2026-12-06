import { describe, expect, it } from 'vitest'
import en from './en'
import zhCn from './zhCn'

function flattenKeys(source: Record<string, unknown>, prefix = '', out: string[] = []): string[] {
  for (const [key, value] of Object.entries(source)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      flattenKeys(value as Record<string, unknown>, path, out)
    }
    else {
      out.push(path)
    }
  }
  return out.sort()
}

describe('i18n locale parity', () => {
  it('keeps zhCn and en translation keys strictly aligned', () => {
    const zhKeys = flattenKeys(zhCn)
    const enKeys = flattenKeys(en)
    const missingInEn = zhKeys.filter(key => !enKeys.includes(key))
    const missingInZh = enKeys.filter(key => !zhKeys.includes(key))

    expect(missingInEn).toEqual([])
    expect(missingInZh).toEqual([])
    expect(zhKeys.length).toBeGreaterThan(0)
  })
})
