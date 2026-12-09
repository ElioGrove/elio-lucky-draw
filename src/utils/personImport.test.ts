// @vitest-environment node
import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { checkWorkbookArchive, importLimits, parsePersonWorkbook } from './personImport'

function workbook(rows: Record<string, unknown>[]) {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'People')
  return XLSX.write(book, { type: 'array', bookType: 'xlsx', compression: false }) as ArrayBuffer
}
describe('bounded participant import', () => {
  it('maps headers without rewriting content or inherited field names', async () => {
    const data = workbook([{ 编号: '001', 姓名: 'name uid', constructor: 'reserved value', custom_name: 'custom value', 部门: 'department' }])
    await checkWorkbookArchive(data)
    expect(parsePersonWorkbook(data)[0]).toMatchObject({ uid: '001', name: 'name uid', custom_name: 'custom value', department: 'department' })
  })
  it('rejects duplicates and missing required values without producing a partial list', () => {
    expect(() => parsePersonWorkbook(workbook([{ Number: '1', Name: 'A' }, { Number: '1', Name: 'B' }]))).toThrow('importInvalid')
    expect(() => parsePersonWorkbook(workbook([{ Number: '1', Name: '' }]))).toThrow('importInvalid')
  })
  it('rejects too many rows and columns', () => {
    const rows = Array.from({ length: importLimits.rows + 1 }, (_, index) => ({ Number: String(index), Name: 'A' }))
    expect(() => parsePersonWorkbook(workbook(rows))).toThrow('importLimit')
    expect(() => parsePersonWorkbook(workbook([Object.fromEntries(Array.from({ length: 51 }, (_, index) => [`Col${index}`, 'X']))]))).toThrow('importLimit')
  })
  it('rejects false expanded sizes in archive metadata', async () => {
    const data = workbook([{ 编号: '1', 姓名: 'A' }])
    const bytes = new DataView(data)
    for (let offset = 0; offset < data.byteLength - 46; offset++) {
      if (bytes.getUint32(offset, true) === 0x02014B50) {
        bytes.setUint32(offset + 24, importLimits.expandedBytes + 1, true)
        break
      }
    }
    await expect(checkWorkbookArchive(data)).rejects.toThrow('importLimit')
  })

  it('rejects a forged empty directory instead of skipping expansion checks', async () => {
    const data = workbook([{ Number: '1', Name: 'A' }])
    const view = new DataView(data)
    view.setUint16(data.byteLength - 22 + 8, 0, true)
    view.setUint16(data.byteLength - 22 + 10, 0, true)
    await expect(checkWorkbookArchive(data)).rejects.toThrow('importInvalid')
  })

  it('rejects conflicting local and central sizes', async () => {
    const data = workbook([{ Number: '1', Name: 'A' }])
    const view = new DataView(data)
    view.setUint32(18, view.getUint32(18, true) + 1, true)
    await expect(checkWorkbookArchive(data)).rejects.toThrow('importInvalid')
  })

  it('checks actual deflated workbook contents and accepts legacy XLS', async () => {
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet([{ Number: '1', Name: 'A' }]), 'People')
    for (const bookType of ['xlsx', 'xls'] as const) {
      const data = XLSX.write(book, { type: 'array', bookType, compression: true }) as ArrayBuffer
      await checkWorkbookArchive(data)
      expect(parsePersonWorkbook(data)[0]).toMatchObject({ uid: '1', name: 'A' })
    }
  })

  it('rejects non-workbook files masquerading as legacy XLS', async () => {
    const fakeHtml = new TextEncoder().encode('<html><body><table><tr><td>1</td></tr></table></body></html>').buffer
    await expect(checkWorkbookArchive(fakeHtml)).rejects.toThrow('importInvalid')
  })

  it('preserves formatted leading zeros in numeric uid cells', async () => {
    const book = XLSX.utils.book_new()
    const sheet = XLSX.utils.aoa_to_sheet([
      ['编号', '姓名'],
      [{ t: 'n', v: 7, z: '00000' }, 'Alice'],
    ])
    XLSX.utils.book_append_sheet(book, sheet, 'People')
    const data = XLSX.write(book, { type: 'array', bookType: 'xlsx', compression: false }) as ArrayBuffer
    await checkWorkbookArchive(data)
    expect(parsePersonWorkbook(data)[0].uid).toBe('00007')
  })

  it('throws importUnsupported when DecompressionStream is unavailable for deflated xlsx', async () => {
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet([{ Number: '1', Name: 'A' }]), 'People')
    const data = XLSX.write(book, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer
    const original = globalThis.DecompressionStream
    ;(globalThis as unknown as Record<string, unknown>).DecompressionStream = undefined
    try {
      await expect(checkWorkbookArchive(data)).rejects.toThrow('importUnsupported')
    }
    finally {
      ;(globalThis as unknown as Record<string, unknown>).DecompressionStream = original
    }
  })
})
