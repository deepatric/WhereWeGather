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

async function init(plugins: Record<string, unknown>) {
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
  await api.loadAMap(settings)
  return api
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('高德 JS API 2.0 回调适配', () => {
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
