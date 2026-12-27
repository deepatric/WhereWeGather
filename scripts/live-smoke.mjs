// Opt-in production check. Consumes a real AMap sample plan and one AI request.
// Never print query strings, request bodies, or credentials.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
const url = process.env.TEST_URL || 'https://deepatric.github.io/WhereWeGather/'
const mobile = !!process.env.MOBILE
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined })
const page = await browser.newPage({
  viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  isMobile: mobile,
  hasTouch: mobile,
})
const activity = new Map()
const mask = (s) =>
  s
    .replace(/https?:\S+/g, '…')
    .replace(/[a-z0-9]{24,}/gi, '…')
    .slice(0, 120)
function record(path, result) {
  const name = mask(path + ' ' + result)
  activity.set(name, (activity.get(name) || 0) + 1)
}
page.on('pageerror', (e) => record('JS', e.message))
page.on('requestfailed', (r) => {
  if (!new URL(r.url()).pathname.startsWith('/tile/'))
    record(new URL(r.url()).pathname, r.failure()?.errorText)
})
page.on('response', async (r) => {
  const path = new URL(r.url()).pathname
  if (!/^\/(?:api\/|_AMapService\/)/.test(path) && r.status() < 400) return
  record(path, r.status())
  if (r.status() >= 400) {
    try {
      const d = await r.json()
      record(path, d.error || d.info || r.status())
    } catch {}
  }
})
page.setDefaultTimeout(20000)
async function ready() {
  await page.locator('.reportBtn:enabled, .danger').first().waitFor({ timeout: 65000 })
  if (await page.locator('.danger').count()) throw Error(mask(await page.locator('.danger').innerText()))
  await expect(page.locator('.mode')).toHaveText('高德实时')
  const map = page.locator('[data-segments]')
  const points = Number(await map.getAttribute('data-route-points'))
  console.log({
    segments: await map.getAttribute('data-segments'),
    points,
    hub: await page.locator('.destination strong').innerText(),
    venues: await page.locator('.venue').count(),
  })
  assert(points > 12)
}
try {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 })
  await ready()
  await page.waitForTimeout(900)
  if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE, fullPage: true })
  if (mobile) await page.getByText('成员与偏好', { exact: true }).click()
  const input = page.locator('.person input').first()
  await input.fill('南京博物院')
  const option = page.locator('.suggestions button:not(.pick)').first()
  await option.click()
  const chosen = await input.inputValue()
  assert(chosen.includes('南京博物院'))
  await expect(page.locator('.liveOrigin').filter({ hasText: chosen }).first()).toBeAttached()
  await expect(page.locator('[data-segments]')).toHaveAttribute('data-segments', '0')
  console.log('Autocomplete and map marker updated:', chosen)
  if (process.env.FULL_TEST) {
    for (const [i, mode] of ['driving', 'riding', 'walking'].entries())
      await page
        .locator('.person select')
        .nth(i + 1)
        .selectOption(mode)
    await page.locator('.calculate').click()
    await ready()
    await page.locator('.reportBtn').click()
    const frame = page.frameLocator('iframe[title="方案书预览"]')
    const summary = await frame.locator('.summary').innerText({ timeout: 35000 })
    console.log(summary.slice(0, 380))
    await expect(frame.locator('tbody tr')).toHaveCount(4)
    if (process.env.REQUIRE_AI) assert(summary.includes('AI 生成'))
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: '下载独立 HTML' }).click()
    const file = await download
    const offline = await browser.newPage()
    await offline.context().setOffline(true)
    const { readFile } = await import('node:fs/promises')
    await offline.setContent(await readFile(await file.path(), 'utf8'))
    assert.equal(await offline.locator('.summary').innerText(), summary)
    await expect(offline.locator('td.mode a')).toHaveCount(4)
    await offline.close()
    console.log('Offline export verified')
  }
} finally {
  console.log(Object.fromEntries(activity))
  await browser.close()
}
