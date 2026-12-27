// Run after starting Vite: node scripts/smoke.mjs
// TEST_URL can also point at a deployed build, including its base path.
import { chromium } from 'playwright'
import { expect as pwExpect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const base = process.env.TEST_URL || 'http://127.0.0.1:5179/'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH || undefined,
})
const errors = []
const expect = pwExpect.configure({ timeout: 10000 })
const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' })
const closeDialog = (page) => button(page.getByRole('dialog'), '关闭').click()
const preview = (page) => page.frameLocator('iframe[title="方案书预览"]')

async function openPage(url, mobile = false) {
  // Fresh context each time. A shared plan must work without sender storage.
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(10000)
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(res.status() + ' ' + new URL(res.url()).pathname)
  })
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await expect(page.getByRole('heading', { name: '在哪聚', exact: true })).toBeVisible()
  return page
}

async function assertNoOverflow(page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
    .toBeLessThanOrEqual(1)
}

async function checkControls(page) {
  await button(page, 'API 设置').click()
  const panel = page.getByRole('dialog')
  await expect(panel.getByLabel('AMap Key', { exact: true })).toHaveValue('')
  await expect(panel.getByLabel('Security JS Code')).toHaveAttribute('type', 'password')
  await closeDialog(page)
  await button(page, '通勤路径').click()
  await expect(button(page, '通勤路径')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.routes circle')).toHaveCount(4)
  const origin = page.locator('.geoLabels .liveOrigin').first()
  await origin.click()
  await expect(origin).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.routeFocus')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(origin).toHaveAttribute('aria-pressed', 'false')
  await button(page, '步行圈').click()
  await expect(page.locator('.venueDot')).toHaveCount(3)
  await expect(page.locator('.mapNote')).toContainText('10 分钟')
  await page.locator('.venueDot').last().click()
  await expect(page.locator('.venueDetail')).toBeVisible()
  await closeDialog(page)
  await button(page, '汇聚示意').click()
  await page.getByTitle('全屏地图').click()
  await expect(page.locator('.leftRail')).not.toBeVisible()
  await page.getByTitle('放大').click()
  await page.getByTitle('回到全局').click()
  await page.getByTitle('返回面板').click()
}

async function setupPeople(page) {
  const rows = page.locator('.person')
  const add = button(page, '添加成员')
  await expect(rows).toHaveCount(4)
  await add.click()
  await rows.last().locator('input').press('Escape')
  await add.click()
  await rows.last().locator('input').press('Escape')
  await expect(rows).toHaveCount(6)
  await expect(add).toHaveCount(0)
  await button(page, '开始计算').click()
  await expect(page.locator('.notice.danger')).toContainText('出发地')
  for (let n = 6; n > 2; n--) await rows.last().locator('.remove').click()
  await expect(rows).toHaveCount(2)
  await expect(rows.first().locator('.remove')).toBeDisabled()
  await button(page, '演示场景').click()
  await expect(rows).toHaveCount(4)
  await expect(rows.first().locator('input')).toHaveValue('仙林大学城')

  // Verify map picking and the input suggestion flow separately.
  await rows.first().getByTitle('地图选点').click()
  await expect(page.locator('.pickTip')).toBeVisible()
  await page.locator('.surface').click({ position: { x: 700, y: 320 } })
  await expect(rows.first().locator('input')).not.toHaveValue('仙林大学城')
  await rows.first().locator('input').fill('南京博物')
  await button(rows.first(), /南京博物院/).click()
  await expect(rows.first().locator('input')).toHaveValue('南京博物院')
  await rows.first().locator('select').selectOption('riding')
  await rows.nth(1).locator('select').selectOption('driving')
  await rows.nth(2).locator('select').selectOption('walking')
  await rows.first().getByTitle('编辑昵称和头像').click()
  await page.getByLabel('昵称', { exact: true }).fill('小小测试员')
  await button(page, '保存成员').click()
  await button(page, /咖啡微醺/).click()
  await button(page, '总耗时短').click()
  await expect(button(page, /咖啡微醺/)).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, '总耗时短')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '开始计算').click()
  await expect(page.locator('.notice')).toHaveCount(0)
  await expect(page.locator('.originPoint')).toHaveCount(4)
  await expect(page.locator('.candidates button').nth(2)).toBeVisible()
}

async function inspectResult(page) {
  const second = page.locator('.candidates button').nth(1)
  const hub = await second.locator('b').innerText()
  const score = await second.locator('strong').innerText()
  await second.click()
  await expect(page.locator('.destination strong')).toHaveText(hub)
  await expect(page.locator('.dial b')).toHaveText(score)
  await expect(page.locator('.geoLabels .livePin b')).toHaveText(hub)
  await page.locator('.metrics').click()
  await expect(page.locator('.commute')).toHaveCount(4)
  await expect(page.locator('.commute').first()).toContainText('小小测试员 · 南京博物院')
  await expect(page.locator('.formula')).toContainText('标准差')
  await closeDialog(page)

  const toggle = page.getByRole('switch', { name: '商业模式透视' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(page.locator('.funnel > div')).toHaveCount(4)
  await expect(page.locator('.funnel')).toContainText(hub)
  await expect(page.locator('.funnel')).toContainText('咖啡微醺')
  await expect(page.locator('.business')).toContainText(/CPM.*CPA/)
  await page.getByTitle('关闭透视').click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')

  await expect(page.locator('.venue')).toHaveCount(3)
  const shops = await page.locator('.shopTitle b').allTextContents()
  await page.locator('.venue').filter({ hasText: '优选好店' }).first().click()
  const nav = new URL(await page.locator('.venueDetail a').getAttribute('href'))
  assert.equal(nav.origin + nav.pathname, 'https://uri.amap.com/marker')
  assert(shops.includes(nav.searchParams.get('name')))
  await button(page, /领取示例券/).click()
  await expect(button(page, /已领取/)).toBeDisabled()
  await closeDialog(page)
  return { hub, score, shops }
}

async function checkReport(frame, { hub, score, shops }) {
  await expect(frame.locator('h1')).toContainText(hub)
  await expect(frame.locator('.score b')).toHaveText(score)
  await expect(frame.locator('.cover')).toContainText('咖啡微醺')
  await expect(frame.locator('tbody tr')).toHaveCount(4)
  await expect(frame.locator('tbody tr').first()).toContainText('南京博物院')
  await expect(frame.locator('tbody tr').first()).toContainText('小小测试员')
  const directions = frame.locator('td.mode a')
  await expect(directions).toHaveText(['骑行 ↗', '驾车 ↗', '步行 ↗', '公共交通 ↗'])
  for (const [index, name] of ['ride', 'car', 'walk', 'bus'].entries()) {
    const link = new URL(await directions.nth(index).getAttribute('href'))
    assert.equal(link.origin + link.pathname, 'https://uri.amap.com/navigation')
    assert.equal(link.searchParams.get('mode'), name)
    assert.equal(link.searchParams.has('from'), false)
  }
  await expect(frame.locator('article h3')).toHaveText(shops)
  await expect(frame.locator('a[href^="https://uri.amap.com/marker?position="]')).toHaveCount(4)
  await expect(frame.locator('script, link[rel="stylesheet"]')).toHaveCount(0)
  await expect(frame.locator('.cards')).toHaveCSS('display', 'grid')
}

async function downloadAndShare(page, result) {
  await button(page, '生成聚会方案书').click()
  await checkReport(preview(page), result)
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, '下载独立 HTML').click()])
  assert.match(file.suggestedFilename(), /\.html$/i)
  const html = await readFile(await file.path(), 'utf8')
  const offline = await browser.newPage()
  await offline.context().setOffline(true)
  await offline.setContent(html)
  await checkReport(offline, result)
  await offline.close()

  await button(page.getByRole('dialog'), '分享方案').click()
  await expect(page.getByAltText('聚会方案二维码')).toBeVisible()
  const link = await page.getByLabel('分享链接').inputValue()
  const target = new URL(link)
  assert.equal(target.origin + target.pathname, new URL(page.url()).origin + new URL(page.url()).pathname)
  assert.match(target.hash, /^#plan=[A-Za-z0-9_-]+$/)
  await closeDialog(page)
  return link
}

async function checkMobile(link, result) {
  const phone = await openPage(link, true)
  await checkReport(preview(phone), result)
  await assertNoOverflow(phone)
  await closeDialog(phone)
  assert.equal(new URL(phone.url()).hash, '')
  await button(phone, '成员与偏好').tap()
  await expect(phone.locator('.editor')).toBeVisible()
  await expect(phone.locator('.results')).not.toBeVisible()
  await phone.locator('.person input').first().fill('南京博物')
  await button(phone, /南京博物院/).tap()
  await button(phone, /公园散步/).tap()
  await button(phone, '人气优先').tap()
  await button(phone, '开始计算').tap()
  await expect(phone.locator('.results')).toBeVisible()
  await expect(phone.locator('.editor')).not.toBeVisible()
  await assertNoOverflow(phone)
  await button(phone, '生成聚会方案书').tap()
  await expect(preview(phone).locator('.cover')).toContainText('公园散步')
  await expect(preview(phone).locator('tbody tr').first()).toContainText('南京博物院')
  await closeDialog(phone)
}

try {
  const desktop = await openPage(base)
  await assertNoOverflow(desktop)
  await expect(desktop.locator('.destination strong')).toHaveText('新街口')
  await expect
    .poll(() =>
      desktop
        .locator('canvas')
        .first()
        .evaluate((el) => el.width),
    )
    .toBeGreaterThan(1000)
  await checkControls(desktop)
  await setupPeople(desktop)
  const result = await inspectResult(desktop)
  const link = await downloadAndShare(desktop, result)
  await checkMobile(link, result)
  assert.deepEqual(errors, [])
  console.log('Smoke passed: desktop editor, map, results, offers, offline HTML, sharing, mobile.')
} finally {
  await browser.close()
}
