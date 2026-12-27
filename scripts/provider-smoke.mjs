// Browser contract test. All third-party calls are intercepted, no account is used.
import { chromium, expect } from '@playwright/test'
import assert from 'node:assert/strict'
const url = process.env.TEST_URL || 'http://127.0.0.1:5179/'
const site = new URL(url)
assert(['localhost', '127.0.0.1', '[::1]'].includes(site.hostname), 'Run the provider smoke test locally')
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined })
function sdkStub() {
  class Events {
    listeners = new Map()
    on(name, listener) {
      if (!this.listeners.has(name)) this.listeners.set(name, new Set())
      this.listeners.get(name).add(listener)
    }
    off(name, listener) {
      this.listeners.get(name)?.delete(listener)
    }
    emit(name) {
      for (const listener of this.listeners.get(name) ?? []) listener({ type: name, target: this })
    }
  }
  class MapStub extends Events {
    items = new Set()
    zoom = 12
    constructor(el) {
      super()
      this.el = el
      window.mockZoom = (value) => this.setZoom(value)
      window.mockRaster = () => {
        const layer = document.createElement('div')
        layer.className = 'amap-layer-tile'
        const tile = document.createElement('img')
        tile.src =
          'data:image/svg+xml,' +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="16"><path fill="#ff8c25" d="M0 0h16v16H0z"/><path fill="#a3ceff" d="M16 0h16v16H16z"/><path fill="#343434" d="M32 0h16v16H32z"/></svg>',
          )
        Object.assign(layer.style, { position: 'absolute', left: '48%', top: '25%' })
        layer.append(tile)
        el.append(layer)
        this.emit('complete')
      }
      // Match each route with its marker, independent of the current palette
      // and the number of outline strokes underneath each route.
      window.mockRouteOpacities = () => {
        const lines = [...this.items].filter((item) => item instanceof Polyline && !item.hidden)
        return [...this.el.querySelectorAll('.liveOrigin')].map((label) => {
          const color = label.parentElement.style.getPropertyValue('--dot-color')
          return lines.filter((line) => line.strokeColor === color).map((line) => line.strokeOpacity ?? 1)
        })
      }
      queueMicrotask(() => this.emit('complete'))
    }
    getZoom() {
      return this.zoom
    }
    setFeatures(features) {
      this.features = features
      this.el.dataset.features = features.join(',')
    }
    setZoom(value) {
      this.zoom = value
      this.emit('zoomend')
    }
    setCity() {}
    setZoomAndCenter(zoom) {
      this.el.dataset.fitZoom = String(zoom)
      this.el.dataset.fits = String(Number(this.el.dataset.fits || 0) + 1)
      this.emit('zoomend')
      this.emit('moveend')
    }
    setFitView() {
      this.emit('moveend')
    }
    add(items) {
      for (const item of [items].flat()) {
        this.items.add(item)
        if (!item.content) continue
        // Give markers independent hit targets like the real map. A naked stack
        // of DOM elements sits behind the left panel and cannot be clicked.
        const origin = item.content.querySelector('.liveOrigin')
        const i = this.el.querySelectorAll('.liveOrigin').length
        Object.assign(item.content.style, {
          position: 'absolute',
          left: origin ? (i % 2 ? '62%' : '38%') : '50%',
          top: origin ? (i < 2 ? '32%' : '68%') : '50%',
        })
        this.el.appendChild(item.content)
      }
    }
    remove(items) {
      for (const item of [items].flat()) {
        this.items.delete(item)
        item.content?.remove()
      }
    }
    destroy() {
      this.listeners.clear()
      this.remove([...this.items])
    }
  }
  class Overlay extends Events {
    constructor(opts) {
      super()
      this.setOptions(opts)
    }
    setOptions(opts) {
      Object.assign(this, opts)
    }
    setPath(path) {
      this.path = path
    }
    hide() {
      this.hidden = true
    }
    show() {
      this.hidden = false
    }
  }
  class Polyline extends Overlay {}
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
    Polyline,
    Transfer: Transit,
    Walking,
    Polygon: Overlay,
  }
  window.onGatherMapReady()
}
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // The two fixtures below take precedence. Block all other remote requests,
  // including accidental calls to a deployed proxy from a local build.
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === site.origin ? route.continue() : route.abort(),
  )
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

  const markers = page.locator('.liveOrigin')
  const layers = page.locator('[data-features]')
  const streets = page.locator('.roadSwitch')
  await expect(layers).toHaveAttribute('data-features', 'bg')
  await streets.click()
  await expect(layers).toHaveAttribute('data-features', 'bg,road')
  await streets.click()
  await expect(layers).toHaveAttribute('data-features', 'bg')
  await page.evaluate(() => window.mockZoom(13))
  await expect(streets).toHaveAttribute('aria-pressed', 'false')
  await expect(layers).toHaveAttribute('data-roads', 'quiet')
  await page.evaluate(() => window.mockZoom(16))
  await expect(layers).toHaveAttribute('data-features', 'bg')
  // A zoomed origin beneath a panel must disappear and be recoverable via fit.
  await markers.first().evaluate((m) => {
    m.parentElement.style.left = '4%'
    window.mockZoom(17)
  })
  const overview = page.locator('.mapNote.offMap')
  await expect(overview).toContainText('1 位成员在视野外')
  await expect(markers.first()).toBeHidden()
  await markers.first().evaluate((m) => (m.parentElement.style.left = '38%'))
  await overview.click()
  await expect(overview).toHaveCount(0)
  await expect(markers.first()).toBeVisible()
  await page.evaluate(() => window.mockZoom(13))
  await streets.click()
  await expect(streets).toHaveAttribute('aria-pressed', 'true')
  await expect(layers).toHaveAttribute('data-features', 'bg,road')
  await page.evaluate(() => window.mockZoom(16))
  await expect(layers).toHaveAttribute('data-features', 'bg,road,point')
  await streets.click()
  await expect(layers).toHaveAttribute('data-features', 'bg')
  await streets.click()
  await page.evaluate(() => window.mockZoom(12))
  await expect(streets).toHaveAttribute('aria-pressed', 'true')
  await streets.click()
  await expect(streets).toHaveAttribute('aria-pressed', 'false')
  await expect(layers).toHaveAttribute('data-features', 'bg')
  const active = page.locator('.liveOrigin[aria-pressed="true"]')
  const focus = page.locator('.routeFocus')
  const opacities = () => page.evaluate(() => window.mockRouteOpacities())
  const allRoutes = await opacities()
  assert.deepEqual(
    allRoutes.map((route) => route.length),
    [2, 2, 2, 2],
  )
  await expect(focus).toHaveCount(0)
  for (const selected of [1, 3]) {
    const marker = markers.nth(selected)
    await marker.click()
    await expect(focus).toBeVisible()
    await expect(marker).toHaveAttribute('aria-pressed', 'true')
    await expect(active).toHaveCount(1)
    await expect
      .poll(async () => {
        const focused = await opacities()
        return focused.map((route, i) => route.map((alpha, j) => alpha >= allRoutes[i][j]))
      })
      .toEqual(allRoutes.map((route, i) => route.map(() => i === selected)))
  }
  await focus.getByRole('button', { name: '显示全部路线' }).click()
  await expect(focus).toHaveCount(0)
  await expect(active).toHaveCount(0)
  await expect.poll(opacities).toEqual(allRoutes)

  // A raster map can report the requested features while still drawing the
  // standard coloured tiles. Check the rendered colours, not only button state.
  await page.evaluate(() => window.mockRaster())
  await expect(layers).toHaveAttribute('data-basemap', 'raster')
  await expect(layers).toHaveAttribute('data-fit-zoom', /^\d+$/)
  const tileColors = async () => {
    const png = await page.locator('.amap-layer-tile img').screenshot()
    return page.evaluate(async (data) => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + data
      await img.decode()
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.drawImage(img, 0, 0)
      return [8, 24, 40].map((x) => [...ctx.getImageData(x, 8, 1, 1).data].slice(0, 3))
    }, png.toString('base64'))
  }
  const [road, water, text] = await tileColors()
  assert(road.every((c) => c > 230) && text.every((c) => c > 230), 'Road and label suppressed')
  assert(water[0] < road[0] - 14 && water[2] > water[0], 'Water outline preserved')
  const fits = await layers.getAttribute('data-fits')
  await page.getByText('逛街出片', { exact: false }).first().click()
  await page.getByText('干饭聚餐', { exact: false }).first().click()
  await expect(layers).toHaveAttribute('data-fits', fits)
  await streets.click()
  const [street, , caption] = await tileColors()
  assert(Math.max(...street) - Math.min(...street) < 3 && caption[0] < 160, 'Muted roads and legible labels')
  await streets.click()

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
    'Browser contract test passed for vector and raster maps, scene changes, route focus, POIs, walking, report and SDK recovery.',
  )
} finally {
  await browser.close()
}
