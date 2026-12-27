// Browser contract test. All third-party calls are intercepted, no account is used.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined })
const url = process.env.TEST_URL || 'http://127.0.0.1:5179/'
function sdkStub() {
  class MapStub {
    constructor(el) {
      this.el = el
    }
    on() {}
    setCity() {}
    setZoomAndCenter() {}
    setFitView() {}
    add(items) {
      for (const item of items) if (item.content) this.el.appendChild(item.content)
    }
    remove() {
      this.el.replaceChildren()
    }
    destroy() {
      this.remove()
    }
  }
  class Overlay {
    constructor(opts) {
      Object.assign(this, opts)
    }
  }
  class POI {
    searchNearBy(word, [x, y], radius, done) {
      const pois = [0.0007, 0.002, 0.0035].map((d, i) => ({
        name: radius === 800 ? '餐厅' + (i + 1) : '地铁站' + (i + 1),
        type: word,
        location: [x + d * (radius === 800 ? 1 : 10), y],
        biz_ext: { rating: '4.6', cost: '80' },
      }))
      done('complete', { poiList: { pois } })
    }
  }
  class Transit {
    search(start, end, done) {
      done('complete', {
        plans: [
          {
            time: 1320,
            distance: 4600,
            segments: [
              { transit_mode: 'WALK', transit: { path: [start, [118.762, 32.072]] } },
              {
                transit_mode: 'SUBWAY',
                transit: {
                  path: [[118.765, 32.073], [118.771, 32.074], end],
                  lines: [{ name: '地铁2号线' }],
                },
              },
            ],
          },
        ],
      })
    }
  }
  class AutoComplete {
    search(word, done) {
      done('complete', { tips: [{ name: word + '院', location: [118.84, 32.04], district: '玄武区' }] })
    }
  }
  class Walking {
    search(start, end, done) {
      done('complete', { routes: [{ time: 280, distance: 570, steps: [{ path: [start, end] }] }] })
    }
  }
  window.AMap = {
    plugin() {},
    Map: MapStub,
    PlaceSearch: POI,
    AutoComplete,
    Marker: Overlay,
    Circle: Overlay,
    Polyline: Overlay,
    Transfer: Transit,
    Walking,
    Polygon: Overlay,
  }
  window.onGatherMapReady()
}
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('https://webapi.amap.com/**', (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '(' + sdkStub.toString() + ')()' }),
  )
  await page.route('https://provider.invalid/**', (route) => {
    const { messages } = route.request().postDataJSON()
    const plan = JSON.parse(messages[1].content)
    const place = plan.places[0]
    assert.equal(plan.groupSize, 4)
    assert.equal(plan.theme, '干饭聚餐')
    assert.equal(place.meters, 570)
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        choices: [
          {
            message: {
              content: JSON.stringify([
                `我们在${plan.meetingPoint}集合，平均 ${plan.meanMinutes} 分钟。`,
                `人齐了就一起步行 ${place.meters} 米。`,
                `到了「${place.name}」，先问问店员今天有什么适合分享的热菜。`,
              ]),
            },
          },
        ],
      },
    })
  })
  await page.goto(url)
  const configure = async () => {
    await page.getByRole('button', { name: 'API 设置' }).click()
    await page.getByLabel('AMap Key', { exact: true }).fill('demo-key-only')
    await page.getByLabel('Security JS Code').fill('demo-security-only')
  }
  await configure()
  await page.locator('summary').click()
  await page.getByLabel('接口地址').fill('https://provider.invalid/completions')
  await page.getByLabel('LLM API Key').fill('llm-test-only')
  await page.getByText('保存并应用').click()
  await expect(page.locator('.mode')).toHaveText('高德实时', { timeout: 15000 })
  await expect(page.locator('.liveOrigin')).toHaveCount(4)
  await expect(page.locator('[data-segments]')).toHaveAttribute('data-segments', '8')
  await expect(page.locator('[data-segments]')).toHaveAttribute('data-route-points', '20')
  await expect(page.locator('.candidates button')).toHaveCount(3)
  await expect(page.locator('.explanation')).toContainText('一起步行 570 米')
  await expect(page.locator('.venue')).toHaveCount(3)
  await expect(page.locator('.ticket')).toHaveCount(0)
  await page.getByText('步行圈', { exact: true }).click()
  await expect(page.locator('.mapNote')).toContainText('方向采样', { timeout: 12000 })
  await page.getByText('生成聚会方案书').click()
  const report = await page.locator('iframe').getAttribute('srcdoc')
  assert(report.includes('AI 生成') && report.includes('适合分享的热菜'))
  assert(
    report.includes('高德周边检索') && !/demo-key-only|demo-security-only|llm-test-only|扫街榜/.test(report),
  )
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await page.locator('.person input').first().fill('南京博物')
  await page.locator('.suggestions button:not(.pick)').first().click()
  await expect(page.locator('.liveOrigin').first()).toContainText('南京博物院')
  await expect(page.locator('[data-segments]')).toHaveAttribute('data-segments', '0')
  await expect(page.locator('.livePin')).toHaveCount(0)
  await expect(page.locator('.reportBtn')).toHaveCount(0)
  await page.getByText('开始计算', { exact: true }).click()
  await expect(page.locator('[data-segments]')).toHaveAttribute('data-segments', '8')
  await page.locator('.demoBtn').click()
  await expect(page.locator('.mode')).toHaveText('演示沙盘')
  await page.route('https://webapi.amap.com/**', (r) => r.abort())
  await page.reload()
  await expect(page.locator('.danger')).toContainText('演示结果')
  await expect(page.locator('.mode')).toHaveText('演示沙盘')
  assert.deepEqual(errors, [])
  console.log(
    'Browser contract test passed for API mode, POIs, walk-time estimate, LLM, report and SDK failure recovery.',
  )
} finally {
  await browser.close()
}
