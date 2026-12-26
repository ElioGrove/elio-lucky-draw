import z from 'zod'
import { isDrawablePrize, numericLimits } from './validation'

const integer = (min: number, max: number) => z.number().int().min(min).max(max)
const id = z.union([z.string(), z.number().finite()])
const prizeId = id.transform(String).pipe(z.string().min(1))
const media = z.object({ id, name: z.string(), url: z.string() })
const libraryItem = media.extend({ id: id.transform(String) })
const batch = z.object({ id: z.string(), count: integer(...numericLimits.prizeCount), isUsedCount: integer(0, numericLimits.prizeCount[1]) })
const auditWinner = z.object({ uid: z.string(), name: z.string() })
const auditEntry = z.object({
  id: z.string(),
  time: z.string(),
  action: z.enum(['void_round', 'void_winner', 'redraw_winner', 'revoke_winner', 'revoke_all', 'delete_winner']),
  prizeId: z.string(),
  prizeName: z.string(),
  winners: z.array(auditWinner).max(100),
})
const prize = z.object({
  id: id.transform(String),
  name: z.string(),
  sort: z.number().finite(),
  isAll: z.boolean(),
  count: integer(...numericLimits.prizeCount),
  isUsedCount: integer(0, numericLimits.prizeCount[1]),
  picture: media,
  separateCount: z.object({ enable: z.boolean(), countList: z.array(batch).max(numericLimits.prizeCount[1]) }),
  desc: z.string(),
  isShow: z.boolean(),
  isUsed: z.boolean(),
  frequency: z.number().finite(),
}).refine(p => p.isUsedCount <= p.count && (!p.separateCount.countList.length || (
  p.separateCount.countList.every(b => b.isUsedCount <= b.count)
  && p.separateCount.countList.reduce((sum, b) => sum + b.count, 0) === p.count
  && p.separateCount.countList.reduce((sum, b) => sum + b.isUsedCount, 0) === p.isUsedCount
)))
const win = z.object({ prizeId, prizeName: z.string(), time: z.string() })
const personFields = z.object({
  id: z.number().finite(),
  uid: z.string(),
  name: z.string(),
  department: z.string(),
  identity: z.string(),
  avatar: z.string(),
  x: z.number().finite().default(1),
  y: z.number().finite().default(1),
  createTime: z.string(),
  updateTime: z.string(),
})
// Reject contradictory legacy arrays before pairing them. Preserve custom Excel columns.
const legacyPerson = personFields.extend({
  isWin: z.boolean(),
  prizeName: z.array(z.string()),
  prizeId: z.array(prizeId),
  prizeTime: z.array(z.string()),
  wins: z.never().optional(),
}).passthrough().refine(p => p.isWin === (p.prizeId.length > 0)
  && p.prizeName.length === p.prizeId.length
  && p.prizeTime.length === p.prizeId.length).transform(({ isWin: _isWin, prizeName, prizeId, prizeTime, ...person }) => ({
  ...person,
  wins: prizeId.map((id, i) => ({ prizeId: id, prizeName: prizeName[i], time: prizeTime[i] })),
}))
const person = z.union([
  personFields.extend({
    wins: z.array(win),
    isWin: z.never().optional(),
    prizeName: z.never().optional(),
    prizeTime: z.never().optional(),
    prizeId: z.never().optional(),
  }).passthrough(),
  legacyPerson,
]).refine(p => p.wins.length < 2 || new Set(p.wins.map(w => w.prizeId)).size === p.wins.length)

export const auditLogLimit = 10000
const prizeState = z.object({
  prizeList: z.array(prize).max(1000),
  currentPrizeId: prizeId.nullable().optional(),
  currentPrize: prize.optional(),
  temporaryPrize: prize,
  auditLog: z.array(auditEntry).max(auditLogLimit).default([]),
}).refine(({ prizeList, temporaryPrize, currentPrizeId, currentPrize }) => {
  const active = temporaryPrize.isShow ? [...prizeList, temporaryPrize] : prizeList
  const ids = new Set(active.map(p => p.id))
  return ids.size === active.length && !ids.has('')
    && (currentPrizeId === undefined ? !!currentPrize : !currentPrize && (currentPrizeId === null || ids.has(currentPrizeId)))
}).transform(({ currentPrize, currentPrizeId, ...state }) => {
  // Old snapshots kept a detached copy. Only the ID can be trusted.
  if (currentPrizeId !== undefined)
    return { ...state, currentPrizeId }
  const { temporaryPrize, prizeList } = state
  const linked = temporaryPrize.isShow && temporaryPrize.id === currentPrize?.id
    ? temporaryPrize
    : prizeList.find(p => p.id === currentPrize?.id)
  const fallback = isDrawablePrize(temporaryPrize) ? temporaryPrize : prizeList.find(isDrawablePrize)
  return { ...state, currentPrizeId: (linked ?? fallback)?.id ?? null }
})

function migratePrizeListVisibility(value: unknown) {
  if (value && typeof value === 'object' && 'isSHowPrizeList' in value && !('isShowPrizeList' in value))
    return { ...value, isShowPrizeList: value.isSHowPrizeList }
  return value
}

export const configSchemas = {
  globalConfig: z.object({ globalConfig: z.preprocess(migratePrizeListVisibility, z.object({
    rowCount: integer(...numericLimits.rowCount),
    isShowPrizeList: z.boolean(),
    isShowAvatar: z.boolean().default(false),
    topTitle: z.string(),
    language: z.enum(['en', 'zhCn']),
    theme: z.object({
      name: z.string(),
      detail: z.record(z.string(), z.unknown()),
      cardColor: z.string(),
      cardWidth: integer(...numericLimits.cardWidth),
      cardHeight: integer(...numericLimits.cardHeight),
      textColor: z.string(),
      luckyCardColor: z.string(),
      textSize: integer(...numericLimits.textSize),
      patternColor: z.string(),
      patternList: z.array(integer(0, 1000000)),
      background: libraryItem.partial(),
    }),
    musicList: z.array(libraryItem).max(1000),
    musicVolume: integer(0, 100).default(100),
    musicMuted: z.boolean().default(false),
    imageList: z.array(libraryItem).max(1000),
  })) }),
  personConfig: z.object({ personConfig: z.object({
    allPersonList: z.array(person).max(100000),
    alreadyPersonList: z.array(person).max(100000).optional(),
  }).refine(p => new Set(p.allPersonList.map(person => person.id)).size === p.allPersonList.length) }),
  prizeConfig: z.object({ prizeConfig: prizeState }),
}
export type ConfigKey = keyof typeof configSchemas
export const configKeys = Object.keys(configSchemas) as ConfigKey[]

export function hasUnsafeKeys(value: unknown): boolean {
  if (!value || typeof value !== 'object')
    return false
  return Object.entries(value).some(([key, item]) => key === '__proto__' || key === 'prototype'
    || (key === 'constructor' && typeof item === 'object') || hasUnsafeKeys(item))
}

export function parseConfig<K extends ConfigKey>(key: K, value: unknown): z.infer<typeof configSchemas[K]> {
  if (hasUnsafeKeys(value))
    throw new Error('Invalid configuration keys')
  return configSchemas[key].parse(value) as z.infer<typeof configSchemas[K]>
}
