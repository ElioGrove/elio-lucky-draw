import type { IPersonConfig } from '@/types/storeType'

const omittedFields = new Set(['x', 'y', 'id', 'avatar', 'createTime', 'updateTime', 'prizeId', 'wins'])
const translatedFields = ['uid', 'name', 'department', 'identity', 'isWin', 'prizeName', 'prizeTime'] as const
const FORMULA_PREFIX_RE = /^[\t\r\n]*[=+\-@]/

export function sanitizeSpreadsheetCell(value: unknown): unknown {
  if (typeof value === 'string' && FORMULA_PREFIX_RE.test(value)) {
    return `'${value}`
  }
  return value
}

export function buildPersonExportRows(people: readonly IPersonConfig[], translate: (key: string) => string) {
  const columns = new Map(translatedFields.map(field => [field as string, translate(`data.${field === 'uid' ? 'number' : field}`)]))
  return people.map(person => Object.fromEntries(
    Object.entries({
      ...person,
      isWin: person.wins.length > 0,
      prizeName: person.wins.map(win => win.prizeName).join(','),
      prizeTime: person.wins.map(win => win.time).join(','),
    })
      .filter(([field]) => !omittedFields.has(field))
      .map(([field, value]) => {
        if (field === 'isWin') {
          value = translate(value ? 'data.yes' : 'data.no')
        }
        return [columns.get(field) ?? field, sanitizeSpreadsheetCell(value)]
      }),
  ))
}
