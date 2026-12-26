import type { IPersonConfig } from '@/types/storeType'
import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { buildPersonExportRows } from './personExport'

describe('participant workbook export', () => {
  it('translates headers without altering keywords, quotes, custom columns, or award contents', () => {
    const person: IPersonConfig & { custom_name: string } = {
      id: 1,
      uid: 'uid-001',
      name: 'name "uid" department identity prizeName prizeTime isWin',
      department: 'department-name',
      identity: 'identity',
      avatar: '',
      x: 1,
      y: 1,
      createTime: '',
      updateTime: '',
      wins: [
        { prizeId: '001', prizeName: 'prizeName "name"', time: '2026-10-03 10:00:00' },
        { prizeId: '002', prizeName: 'uid prizeTime', time: '2026-10-03 10:01:00' },
      ],
      custom_name: 'name uid',
    }
    const before = JSON.stringify(person)
    const labels: Record<string, string> = {
      'data.number': '编号',
      'data.name': '姓名',
      'data.department': '部门',
      'data.identity': '职位',
      'data.isWin': '是否中奖',
      'data.prizeName': '奖项名称',
      'data.prizeTime': '中奖时间',
      'data.yes': '是',
      'data.no': '否',
    }
    const rows = buildPersonExportRows([person], key => labels[key])
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), 'Sheet1')
    const result = XLSX.read(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }), { type: 'array' })
    const exported = XLSX.utils.sheet_to_json(result.Sheets.Sheet1)[0]

    expect(exported).toEqual({
      编号: person.uid,
      姓名: person.name,
      部门: person.department,
      职位: person.identity,
      是否中奖: '是',
      奖项名称: 'prizeName "name",uid prizeTime',
      中奖时间: '2026-10-03 10:00:00,2026-10-03 10:01:00',
      custom_name: person.custom_name,
    })
    expect(JSON.stringify(person)).toBe(before)
  })

  it('writes formula-like custom headers as distinct text cells without merging quoted names', () => {
    const custom = { '=1+1': 'first', '\'=1+1': 'second', '+2': 'third', '-3': 'fourth', '@name': 'last' }
    const person = {
      id: 3,
      uid: '003',
      name: 'Test',
      department: '',
      identity: '',
      avatar: '',
      x: 1,
      y: 1,
      createTime: '',
      updateTime: '',
      wins: [],
      ...custom,
    }
    const sheet = XLSX.utils.json_to_sheet(buildPersonExportRows([person], key => key))
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Roster')
    const saved = XLSX.read(XLSX.write(book, { type: 'array', bookType: 'xlsx' }), { type: 'array' }).Sheets.Roster
    expect(XLSX.utils.sheet_to_json(saved)[0]).toMatchObject(custom)
    for (const key of Object.keys(custom)) {
      const header = Object.values(saved).find(cell => cell.v === key)
      expect(header?.t).toBe('s')
      expect(header?.f).toBeUndefined()
    }
  })

  it('neutralizes spreadsheet formula prefixes on exported cells', () => {
    const person: IPersonConfig = {
      id: 2,
      uid: '=1+1',
      name: '+CMD()',
      department: '-2+3',
      identity: '@SUM(A1)',
      avatar: '',
      x: 1,
      y: 1,
      createTime: '',
      updateTime: '',
      wins: [],
    }
    const rows = buildPersonExportRows([person], key => key)
    expect(rows[0]).toMatchObject({
      'data.number': '\'=1+1',
      'data.name': '\'+CMD()',
      'data.department': '\'-2+3',
      'data.identity': '\'@SUM(A1)',
    })
  })
})
