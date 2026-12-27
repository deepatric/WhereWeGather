import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoHubs, preset } from '../data/demo'
import { evaluate } from '../engine/metrics'
import type { Mode, Point, Settings } from '../types'
import { generateExplanation } from './llm'

const settings: Settings = {
  key: 'test-only',
  security: 'demo-code',
  city: '南京',
  provider: 'openai',
  llmKey: 'test-model-key',
  endpoint: '',
  model: '',
}
const hub = demoHubs[0]
type Done = (status: string, result: unknown) => void
const start = preset[0].origin.point
const point = { getLng: () => start[0], getLat: () => start[1] }
const walking = (distance: number) => ({
  routes: [{ time: 360, distance, steps: [{ path: [point, hub.point] }] }],
})

async function init(plugins: Record<string, unknown>, configuration = settings) {
  vi.resetModules()
  const api = await import('./amap')
  vi.stubGlobal('AMap', { Map: class {}, plugin: vi.fn(), ...plugins })
  vi.stubGlobal('document', {
    createElement: () => ({}),
    head: {
      appendChild(script: { src: string }) {
        const url = new URL(script.src)
        expect(url.searchParams.get('v')).toBe('2.0')
        expect(url.searchParams.has('securityJsCode')).toBe(false)
        Reflect.get(globalThis, url.searchParams.get('callback')!)()
      },
    },
  })
  await api.loadAMap(configuration)
  return api
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('高德 JS API 2.0 回调适配', () => {
  it('代理模式仅向 SDK 配置 serviceHost，切换代理或认证模式需要重新加载', async () => {
    vi.stubGlobal('location', { origin: 'https://gather.example' })
    const { loadAMap } = await init({}, { ...settings, serviceHost: '/_AMapService/' })
    expect(Reflect.get(globalThis, '_AMapSecurityConfig')).toEqual({
      serviceHost: 'https://gather.example/_AMapService',
    })
    await expect(loadAMap({ ...settings, serviceHost: 'https://gather.example' })).resolves.toBeDefined()
    await expect(loadAMap(settings)).rejects.toThrow('刷新')
    await expect(loadAMap({ ...settings, serviceHost: 'http://other.example' })).rejects.toThrow('HTTPS')
    await expect(loadAMap({ ...settings, serviceHost: 'https://other.example/?secret=1' })).rejects.toThrow(
      '代理',
    )
  })

  it('无坐标的同名提示可由 POI 检索补齐，优先精确匹配并去重', async () => {
    const { suggest } = await init({
      AutoComplete: class {
        search(name: string, done: Done) {
          done('complete', {
            tips: [
              { name, location: [] },
              { name: name + '南门', location: start },
            ],
          })
        }
      },
      PlaceSearch: class {
        search(name: string, done: Done) {
          done('complete', {
            poiList: {
              pois: [
                { name, location: hub.point },
                { name: name + '南门', location: point },
              ],
            },
          })
        }
      },
    })
    expect(await suggest(' 地铁站 ', '南京')).toMatchObject([
      { name: '地铁站', point: hub.point },
      { name: '地铁站南门', point: start },
    ])
  })

  it('输入提示和 POI 均无结果时回退到地址解析，排除仅命中区县中心点的地址', async () => {
    const search = vi.fn((_: string, done: Done) => done('no_data', {}))
    const { suggest } = await init({
      AutoComplete: class {
        search = search
      },
      PlaceSearch: class {
        search = search
      },
      Geocoder: class {
        getLocation(name: string, done: Done) {
          done('complete', {
            geocodes: [
              { location: hub.point, formattedAddress: '鼓楼区', level: '区县' },
              { location: start, formattedAddress: name, level: '门牌号' },
            ],
          })
        }
      },
    })
    expect(await suggest('湖南路1号', '南京')).toMatchObject([{ name: '湖南路1号', point: start }])
    expect(search).toHaveBeenCalledTimes(2)
  })

  it('坐标对象可互转，过滤无坐标提示，逆编码保留用户点选位置', async () => {
    const { suggest, geocode, reverse, loadAMap } = await init({
      AutoComplete: class {
        search(name: string, done: Done) {
          done('complete', { tips: [{ name }, { name, location: point }] })
        }
      },
      Geocoder: class {
        getLocation(_: string, done: Done) {
          done('complete', { geocodes: [{ location: start.join(',') }] })
        }
        getAddress(_: Point, done: Done) {
          done('complete', { regeocode: { formattedAddress: '鼓楼广场', pois: [{ name: '鼓楼' }] } })
        }
      },
    })
    expect(await suggest('仙林', '南京')).toMatchObject([{ name: '仙林', point: start }])
    expect((await geocode('仙林', '南京')).point).toEqual(start)
    expect(await reverse(hub.point, '南京')).toMatchObject({ name: '鼓楼', point: hub.point })
    await expect(loadAMap({ ...settings, key: 'changed' })).rejects.toThrow('刷新')
  })

  it('公交只对上车段计数，四种路线保持输入顺序，秒数向上换算为分钟', async () => {
    const { getRoutes } = await init({
      Transfer: class {
        search(_: Point, end: Point, done: Done) {
          done('complete', {
            plans: [
              {
                time: 1201,
                distance: 5600,
                path: [point, end],
                segments: [
                  { transit_mode: 'WALK' },
                  { transit_mode: 'BUS', transit: { lines: [{ name: '2路' }, { name: '3路' }] } },
                  { transit_mode: 'SUBWAY', transit: { lines: [{ name: '1号线(开往新街口)' }] } },
                ],
              },
            ],
          })
        }
      },
      Driving: class {
        search(_: Point, end: Point, done: Done) {
          done('complete', { routes: [{ time: 420, distance: 1000, steps: [{ path: [point, end] }] }] })
        }
      },
      Riding: class {
        search(_: Point, end: Point, done: Done) {
          done('complete', { routes: [{ time: 300, distance: 800, rides: [{ path: [point, end] }] }] })
        }
      },
      Walking: class {
        search(_: Point, __: Point, done: Done) {
          done('complete', walking(400))
        }
      },
    })
    const modes: Mode[] = ['transit', 'driving', 'riding', 'walking']
    const routes = await getRoutes(
      preset.map((m, i) => ({ ...m, mode: modes[i] })),
      hub,
      '南京',
    )
    expect(routes.map((r) => r.minutes)).toEqual([21, 7, 5, 6])
    expect(routes[0]).toMatchObject({ transfers: 1, lines: ['2路', '1号线'] })
    expect(routes.every((r) => r.path?.length === 2)).toBe(true)
    expect(routes.every((r) => r.paths?.[0].length === 2)).toBe(true)
  })

  it('公交分段优先于全程概要，站口与站台的断点间不绘制假轨迹', async () => {
    const gate: Point = [118.78, 32.04]
    const platform: Point = [118.781, 32.041]
    const { getRoutes } = await init({
      Transfer: class {
        search(_: Point, end: Point, done: Done) {
          done('complete', {
            plans: [
              {
                time: 1100,
                distance: 3000,
                path: [start, end],
                segments: [
                  { transit_mode: 'WALK', transit: { path: [start, gate] } },
                  { transit_mode: 'SUBWAY', transit: { path: [platform, end] } },
                ],
              },
            ],
          })
        }
      },
    })
    const [route] = await getRoutes([preset[0]], hub, '南京')
    expect(route.paths).toEqual([
      [start, gate],
      [platform, hub.point],
    ])
    expect(route.path).toBeUndefined()
  })

  it('步行与骑行按相同端点拼接，驾车遇空坐标断开，公交无轨迹时保留通勤统计', async () => {
    const a: Point = [118.822, 32.065]
    const b: Point = [118.802, 32.055]
    const result = (shape: object) =>
      class {
        search(_: Point, __: Point, done: Done) {
          done('complete', { routes: [{ time: 820, distance: 2300, ...shape }] })
        }
      }
    const { getRoutes } = await init({
      Transfer: result({
        segments: [{ transit_mode: 'BUS', transit: { origin: start, destination: hub.point } }],
      }),
      Walking: result({ steps: [{ path: [point, a, a] }, { path: [a, hub.point] }] }),
      Riding: result({ rides: [{ polyline: [start, a, hub.point].join(';') }] }),
      Driving: result({ steps: [{ path: [start, a, ['', 32], b, hub.point] }] }),
    })
    const modes: Mode[] = ['transit', 'walking', 'riding', 'driving']
    const [transit, walk, ride, drive] = await getRoutes(
      preset.map((m, i) => ({ ...m, mode: modes[i] })),
      hub,
      '南京',
    )
    expect(transit).toMatchObject({ minutes: 14, distance: 2300 })
    expect(transit.paths).toBeUndefined()
    expect(transit.path).toBeUndefined()
    expect(walk.path).toEqual([start, a, hub.point])
    expect(ride.paths).toEqual([walk.path])
    expect(drive.paths).toEqual([
      [start, a],
      [b, hub.point],
    ])
    expect(drive.path).toBeUndefined()
  })

  it('过滤搜索返回的公司、办公楼和站口，保留商场与有冠名的地铁站', async () => {
    const { findHubs } = await init({
      PlaceSearch: class {
        searchNearBy(_: string, [x, y]: Point, _radius: number, done: Done) {
          const pois = [
            ['某电子商城有限公司', '商场'],
            ['购物中心管理部', '公司企业'],
            ['商场写字楼', '商务写字楼'],
            ['鼓楼地铁站1号口', '地铁站出入口'],
            ['西安门·浦发银行(地铁站)', '交通设施服务;地铁站'],
            ['万象天地', '购物服务;商场;购物中心'],
            ['大行宫(地铁站)', '交通设施服务;地铁站'],
          ].map(([name, type], i) => ({ name, type, location: [x + (i - 3) * 0.009, y] }))
          done('complete', { poiList: { pois } })
        }
      },
    })
    const hubs = await findHubs(preset, '南京')
    expect(hubs.map((h) => h.name).sort()).toEqual(
      ['西安门·浦发银行(地铁站)', '万象天地', '大行宫(地铁站)'].sort(),
    )
  })
  it('只给步行圈内的南京确切门店附上历史来源和代表菜，编号冲突或跨城市时不附榜单', async () => {
    const { nearby } = await init({
      PlaceSearch: class {
        searchNearBy(_: string, [x, y]: Point, _radius: number, done: Done) {
          const pois = [
            { name: '鲍师傅糕点（新街口店）', id: 'B0FFHXHP11', location: [x + 0.001, y] },
            { name: '芳婆糕团店(王府大街店)', id: 'BDIFFERENT', location: [x + 0.002, y] },
            { name: '滨寿司(新街口中央商场店)', id: 'B0JU35336G', location: [x - 0.003, y] },
          ].map((poi) => ({ ...poi, type: '餐饮服务', cityname: '南京市', district: '秦淮区' }))
          done('complete', { poiList: { pois } })
        }
      },
      Walking: class {
        search(origin: Point, end: Point, done: Done) {
          done('complete', walking(origin[0] < end[0] ? 290 : 830))
        }
      },
    })
    const results = await nearby(hub, 'food', '南京')
    expect(results).toHaveLength(2)
    const matched = results.find((v) => v.name.startsWith('鲍师傅'))
    expect(matched).toMatchObject({
      poiId: 'B0FFHXHP11',
      signature: ['海苔肉松小贝'],
      sourceLabel: '2025 高德状元榜·美食 · 高德地图',
      sourceUrl: 'https://www.amap.com/ranking/nanjing/food/320104',
      walkVerified: true,
      distance: 290,
    })
    expect(matched?.rank).toBeUndefined()
    expect(matched?.coupon).toBeUndefined()
    expect(results.find((v) => v.name.startsWith('芳婆'))?.sourceUrl).toBeUndefined()
    expect(results.some((v) => v.name.startsWith('滨寿司'))).toBe(false)
    expect((await nearby(hub, 'food', '杭州')).every((v) => !v.sourceLabel)).toBe(true)
  })
  it('筛选聚会候选，剔除步行超过 800 米的商户，保留缺失的人均和榜单字段', async () => {
    const { findHubs, nearby } = await init({
      PlaceSearch: class {
        searchNearBy(_: string, [x, y]: Point, radius: number, done: Done) {
          const pois =
            radius === 800
              ? [
                  { name: '咖啡屋', location: [x + 0.001, y] },
                  { name: '隔河咖啡屋', location: [x - 0.002, y] },
                ]
              : [0, 0.001, 0.01, 0.02].map((d) => ({ name: '地铁站' + d, location: [x + d, y] }))
          done('complete', { poiList: { pois } })
        }
      },
      Walking: class {
        search(origin: Point, end: Point, done: Done) {
          done('complete', walking(origin[0] < end[0] ? 350 : 830))
        }
      },
    })
    expect(await findHubs(preset, '南京')).toHaveLength(3)
    const venues = await nearby(hub, 'coffee', '南京')
    expect(venues).toMatchObject([{ name: '咖啡屋', distance: 350, walkVerified: true }])
    expect(venues[0].rank).toBeUndefined()
    expect(venues[0].price).toBeUndefined()
  })
})

describe('聚会解读接口', () => {
  const candidate = evaluate(
    hub,
    preset.map(() => ({ distance: 4231, minutes: 26, transfers: 1 })),
    'fair',
  )
  it.each(['openai', 'gemini'] as const)('%s 仅发送匿名摘要，密钥放入请求头', async (provider) => {
    const lines = ['新街口集合。', '时间很接近。', '大家一起选店。']
    const text = JSON.stringify(lines)
    vi.stubGlobal('fetch', async (url: URL, options: RequestInit) => {
      expect(url.href).not.toContain(settings.llmKey)
      expect(options.body).not.toContain(settings.llmKey)
      expect(options.body).not.toContain(preset[0].name)
      expect(options.body).not.toContain(preset[0].origin.name)
      const auth = new Headers(options.headers).get(
        provider === 'openai' ? 'Authorization' : 'x-goog-api-key',
      )
      expect(auth).toContain(settings.llmKey)
      return Response.json(
        provider === 'openai'
          ? { choices: [{ message: { content: text } }] }
          : { candidates: [{ content: { parts: [{ text }] } }] },
      )
    })
    expect(await generateExplanation({ ...settings, provider }, candidate, preset, [], 'food')).toEqual(lines)
  })

  it('模型响应不合规时交给本地规则兜底', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ choices: [{ message: { content: '[]' } }] }))
    await expect(generateExplanation(settings, candidate, preset, [], 'food')).rejects.toThrow('格式')
  })
})
