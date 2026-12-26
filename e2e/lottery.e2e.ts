import type { Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test as base, expect } from '@playwright/test'
import * as XLSX from 'xlsx'

const offlineUrl = pathToFileURL(resolve('dist-file/index.html')).href
const roster = Array.from({ length: 8 }, (_, index) => ({ 编号: `QA${index + 1}`, 姓名: `测试人员${index + 1}` }))

// Record and fail unexpected requests instead of silently masking tracking scripts.
// Each test uses a fresh browser context, including the opt-in production check.
const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    const origin = new URL(baseURL!).origin
    const unexpected: string[] = []
    context.on('weberror', error => unexpected.push(error.error().message))
    context.on('response', (response) => {
      const headers = response.headers()
      if (headers.nel && !/"max_age"\s*:\s*0\b/.test(headers.nel))
        unexpected.push(`Active network reporting on ${new URL(response.url()).pathname}`)
      if (response.status() >= 400)
        unexpected.push(`${response.status()} ${new URL(response.url()).pathname}`)
    })
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.protocol === 'file:' || url.protocol === 'data:' || url.protocol === 'blob:')
        return route.continue()
      if (url.origin !== origin || !['GET', 'HEAD'].includes(request.method()) || request.resourceType() === 'ping') {
        unexpected.push([request.method(), url.origin, url.pathname].join(' '))
        return route.abort()
      }
      return route.continue()
    })
    await use(context)
    expect(unexpected, 'Expected successful same-origin reads and no page errors').toEqual([])
  },
})

test('loads the home page and admin screens without external scripts or usage events', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.header-title')).toBeVisible()
  await expect(page.locator('script[data-website-id], script[data-cf-beacon]')).toHaveCount(0)
  await expect(page.locator('script[src]')).toHaveCount(1)
  for (const path of ['prize', 'global/image', 'global/music', 'support', 'readme']) {
    await page.goto(`/config/${path}`)
    await expect(page.locator('main .config-page')).toBeVisible()
  }
  await expect(page.getByText('网页版和离线版均不加载访问统计脚本', { exact: false })).toBeVisible()
})

async function importRoster(page: Page, offline = false) {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(roster), 'People')
  await page.goto(offline ? `${offlineUrl}#/config/person/all` : '/config/person/all')
  await page.locator('#person-import').setInputFiles({
    name: 'roster.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true }),
  })
  await expect(page.locator('.table:not(.table-sm) tbody tr')).toHaveCount(roster.length)
}

async function draw(page: Page, count = 3, temporary = false) {
  await page.getByRole('button', { name: /返回抽奖大屏/ }).click()
  if (temporary) {
    await page.getByRole('button', { name: '添加抽奖' }).click()
    const dialog = page.locator('dialog[open]')
    await dialog.locator('input[type=text]').fill('临时奖')
    await dialog.getByRole('button', { name: '确认' }).click()
  }
  await page.locator('.btn-enter').press('Enter')
  await page.locator('#menu .btn-start:not(.btn-enter):not(.btn-draw)').press('Enter')
  await page.locator('.btn-draw').press('Enter')
  await expect(page.locator('.btn-cancel')).toBeEnabled()
  const names = page.locator('.lucky-element-card .card-name')
  await expect(names).toHaveCount(count)
  await expect(names.first()).toHaveCSS('position', 'absolute')
  const winners = await names.allTextContents()
  expect(new Set(winners).size).toBe(count)
  return winners
}

async function verifyWinners(page: Page, expected: string[]) {
  const rows = page.locator('.table:not(.table-sm) tbody tr').filter({ hasText: /测试人员/ })
  await expect(rows).toHaveCount(expected.length)
  for (const name of expected)
    await expect(rows.filter({ hasText: name })).toHaveCount(1)
}

for (const offline of [false, true]) {
  test(`${offline ? 'offline file' : 'web'} imports Excel and persists revealed winners through reload`, async ({ page, context }) => {
    if (offline)
      await context.setOffline(true)
    await importRoster(page, offline)
    const winners = await draw(page)
    if (offline)
      await expect(page.locator('script[type=module], script[src^=http], link[crossorigin]')).toHaveCount(0)
    await page.reload()
    await expect(page.locator('.btn-enter')).toHaveText('继续')
    await page.locator('.btn-enter').press('Enter')
    await expect(page.locator('#menu .btn-start:not(.btn-enter)')).toHaveText('开始')
    await expect(page.locator('.current-prize .card-title')).toHaveText('二等奖')
    await page.goto(offline ? `${offlineUrl}#/config/person/already` : '/config/person/already')
    await verifyWinners(page, winners)
  })
}

test('offline file shows both guides without fetching markdown', async ({ page, context }) => {
  const requested: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('.md'))
      requested.push(request.url())
  })
  await context.setOffline(true)
  await page.goto(`${offlineUrl}#/config/readme`)
  await expect(page.locator('.admin-readme h2').first()).toHaveText('操作步骤')
  await page.goto(`${offlineUrl}#/config/global/face`)
  await page.locator('select').filter({ has: page.locator('option[value=en]') }).selectOption('en')
  await page.goto(`${offlineUrl}#/config/readme`)
  await expect(page.locator('.admin-readme h2').first()).toHaveText('Operation Steps')
  expect(requested).toEqual([])
})

test('batch settings reopen after native cancel, close and Escape', async ({ page }) => {
  await page.goto('/config/prize')
  const settings = page.getByRole('button', { name: '设置', exact: true }).first()
  const dialog = page.locator('dialog[open]')
  for (const action of ['cancel', 'close', 'escape']) {
    await settings.click()
    await expect(dialog).toBeVisible()
    if (action === 'escape')
      await page.keyboard.press('Escape')
    else if (action === 'cancel')
      await dialog.evaluate(el => (el as HTMLDialogElement).requestClose())
    else
      await dialog.evaluate(el => (el as HTMLDialogElement).close())
    await expect(dialog).toHaveCount(0)
  }
  await settings.click()
  await dialog.getByRole('button', { name: '确认' }).click()
  await expect(dialog).toHaveCount(0)
})

for (const temporary of [false, true]) {
  test(`viewing a completed ${temporary ? 'temporary' : 'regular'} prize in another tab preserves stage controls`, async ({ page, context }) => {
    await importRoster(page)
    const original = await draw(page, temporary ? 1 : 3, temporary)
    const saved = await page.evaluate(() => localStorage.getItem('prizeConfig'))
    const viewer = await context.newPage()
    await viewer.goto('/config/person/already')
    await verifyWinners(viewer, original)
    await viewer.goto('/home')
    await expect(viewer.locator('.btn-enter')).toHaveText('继续')
    expect(await viewer.evaluate(() => localStorage.getItem('prizeConfig'))).toBe(saved)
    await page.bringToFront()
    await expect(page.locator('.btn-cancel')).toBeEnabled()
    const winner = page.locator('.lucky-element-card').first()
    await winner.click()
    await page.locator('dialog[open] .admin-btn-primary').click()
    await expect(winner.locator('.card-name')).not.toHaveText(original[0])
    await page.locator('.btn-cancel').click()
    await page.locator('dialog[open] .admin-btn-primary').click()
    await expect(page.locator('.lucky-element-card')).toHaveCount(0)
    await viewer.goto('/config/person/already')
    await expect(viewer.locator('.config-page')).toBeVisible()
    await verifyWinners(viewer, [])
  })
}

test('redraw replaces one winner and void restores all three slots', async ({ page }) => {
  await importRoster(page)
  const original = await draw(page)
  const cards = page.locator('.lucky-element-card')
  await cards.first().click()
  await page.locator('dialog[open] .admin-btn-primary').click()
  await expect(cards.first().locator('.card-name')).not.toHaveText(original[0])
  await expect(cards).toHaveCount(3)
  await page.locator('.btn-cancel').click()
  await page.locator('dialog[open] .admin-btn-primary').click()
  await expect(cards).toHaveCount(0)
  await expect(page.locator('#menu .btn-start')).toBeVisible()
  await page.goto('/config/person/already')
  await verifyWinners(page, [])
  await expect(page.getByText('已中奖人数', { exact: false }).first()).toContainText('0')
  await draw(page)
})

test('a stale confirmation cannot undo a replacement in another tab', async ({ page, context }) => {
  await importRoster(page)
  const admin = await context.newPage()
  await admin.goto('/config/person/already')
  await expect(admin.locator('.config-page')).toBeVisible()
  const original = await draw(page)
  await page.locator('.btn-cancel').click()
  await expect(page.locator('dialog[open]')).toBeVisible()
  await verifyWinners(admin, original)
  const rows = admin.locator('.table:not(.table-sm) tbody tr')
  const removed = (await rows.first().locator('td').nth(1).textContent())?.trim()
  expect(original).toContain(removed)
  await rows.first().getByRole('button').click()
  await admin.locator('dialog[open] .admin-btn-primary').click()
  await expect(rows).toHaveCount(2)
  await expect(page.locator('.btn-cancel')).toBeDisabled()
  const [replacement] = await draw(admin, 1)
  await page.locator('dialog[open] .admin-btn-primary').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await page.goto('/config/person/already')
  await verifyWinners(page, [...original.filter(name => name !== removed), replacement])
})

test('backup restores winners and colors after the roster is cleared', async ({ page }) => {
  await importRoster(page)
  const winners = await draw(page)
  await page.goto('/config/global/face')
  const color = page.locator('input[type=color]').first()
  await color.fill('#123456')
  await expect(page.locator('input[aria-label$="HEX / RGB"]').first()).toHaveValue('#123456')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出完整备份' }).click()
  const buffer = await readFile(await (await download).path())
  expect(JSON.parse(buffer.toString()).version).toBe(2)
  await page.goto('/config/person/all')
  await page.getByRole('button', { name: '删除全部' }).click()
  await page.locator('dialog[open] .admin-btn-danger-solid').click()
  await expect(page.getByRole('button', { name: /人员列表 0/ })).toBeVisible()
  await page.goto('/config/global/face')
  await color.fill('#abcdef')
  await page.locator('#backup-import').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer })
  await Promise.all([page.waitForEvent('load'), page.locator('dialog[open] .admin-btn-primary').click()])
  await expect(color).toHaveValue('#123456')
  await page.goto('/config/person/already')
  await verifyWinners(page, winners)
})

test('restores v1 history, draws only remaining slots and re-exports a single v2 history', async ({ page }) => {
  await page.goto('/config/global/face')
  const exportEvent = async () => {
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: '导出完整备份' }).click()
    return JSON.parse(await readFile(await (await download).path(), 'utf8'))
  }
  const legacy = await exportEvent()
  legacy.version = 1
  const prizes = legacy.prizes.prizeConfig
  const first = prizes.prizeList[0]
  first.id = 7
  first.isUsedCount = 1
  first.separateCount = {
    enable: false,
    countList: [1, 0, 0].map((isUsedCount, i) => ({ id: String(i), count: 1, isUsedCount })),
  }
  prizes.currentPrize = { ...first, name: 'Stale copy' }
  delete prizes.currentPrizeId
  const previous = roster[0].姓名
  legacy.people.personConfig.allPersonList = roster.map(({ 编号, 姓名 }, index) => ({
    id: index,
    uid: 编号,
    name: 姓名,
    department: '',
    identity: '',
    avatar: '',
    createTime: '',
    updateTime: '',
    isWin: index === 0,
    prizeId: index ? [] : ['7'],
    prizeName: index ? [] : ['原名称'],
    prizeTime: index ? [] : ['T1'],
  }))
  await page.locator('#backup-import').setInputFiles({
    name: 'legacy.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(legacy)),
  })
  await Promise.all([page.waitForEvent('load'), page.locator('dialog[open] .admin-btn-primary').click()])
  const additional = await draw(page, 2)
  expect(additional).not.toContain(previous)
  await page.reload()
  await expect(page.locator('.btn-enter')).toHaveText('继续')
  await page.goto('/config/person/already')
  await verifyWinners(page, [previous, ...additional])
  await page.goto('/config/global/face')
  const saved = await exportEvent()
  expect(saved.version).toBe(2)
  expect(saved.prizes.prizeConfig).not.toHaveProperty('currentPrize')
  expect(saved.prizes.prizeConfig.prizeList[0]).toMatchObject({ id: '7', isUsedCount: 3, name: first.name })
  expect(saved.prizes.prizeConfig.prizeList[0].separateCount).toMatchObject({
    enable: false,
    countList: [{ isUsedCount: 1 }, { isUsedCount: 1 }, { isUsedCount: 1 }],
  })
  const person = saved.people.personConfig.allPersonList[0]
  expect(person.wins).toEqual([{ prizeId: '7', prizeName: '原名称', time: 'T1' }])
  expect(person).not.toHaveProperty('isWin')
})
