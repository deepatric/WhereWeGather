import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoVenues, preset } from '../src/data/demo'
import { demoPlan, explain } from '../src/engine'
import { generateExplanation } from '../src/services/llm'
import { visitIdea } from '../src/report/story'
import type { Scene, Settings, Venue } from '../src/types'

const hub = demoPlan(preset, 'food', 'fair').candidates[0]
const first: Venue = {
  ...demoVenues(hub, 'food')[0],
  name: '示例小馆(东门店)',
  distance: 210,
  sourceLabel: '城市报道',
  sourceUrl: 'https://example.org/menu',
  signature: ['锅贴', '馄饨'],
}
const settings: Settings = {
  key: 'PRIVATE_MAP_KEY',
  security: 'PRIVATE_SECURITY',
  city: '南京',
  provider: 'openai',
  endpoint: '',
  model: '',
  llmKey: '',
  llmProxy: 'https://proxy.example.org',
}
const reply = [
  '咱们 4 个人在新街口碰头，平均约 25 分钟。',
  '先到的发张照片，人齐后一起步行 210 米。',
  '到了示例小馆（东门店）先问问有没有锅贴，趁脆分着尝。',
]
afterEach(() => vi.unstubAllGlobals())

describe('本地行程文案', () => {
  it('依据每人的通勤信息提醒错峰出门，并把报道菜名写成询问建议', () => {
    const [start, walk, eat] = explain(hub, preset, [first], 'food')
    expect(start).toContain('4 个人在新街口')
    expect(walk).toContain('阿橘可以比蓝鲸早 20 分钟')
    expect(walk).toContain('210 米')
    expect(eat).toContain(first.name)
    expect(eat).toContain('问问今天还有没有锅贴和馄饨')
    expect(eat).not.toMatch(/必点|保证|在售/)
  })

  it.each([
    ['food', '盐水鸭'],
    ['coffee', '拿铁'],
    ['shopping', '橱窗'],
    ['games', '4 人'],
    ['park', '树荫'],
  ] as [Scene, string][])('%s 场景与具体活动匹配，缺少场地时不编造门店或距离', (scene, keyword) => {
    const venues = demoVenues(hub, scene)
    const lines = explain(hub, preset, venues, scene)
    expect(lines[2]).toContain(keyword)
    const empty = explain(hub, preset, [], scene).join('')
    expect(empty).not.toContain(venues[0].name)
    expect(empty).not.toMatch(/\d+\s*米/)
  })
})

describe('未精确匹配榜单时的点单建议', () => {
  const place = (name: string, ...tags: string[]): Venue => ({
    name,
    tags,
    point: hub.point,
    distance: 165,
    fit: 91,
    popularity: 90,
  })
  it.each([
    ['南京大牌档（珠江路店）', '中餐厅', '烤鸭包'],
    ['鸡鸣汤包(鼓楼店)', '江苏菜', '鲜肉汤包'],
    ['回味鸭血粉丝汤', '快餐', '鸭血粉丝汤'],
    ['芳婆糕团店', '地方小吃', '乌饭团'],
    ['金陵小馆', '淮扬菜', '盐水鸭'],
    ['李记清真馆', '清真菜', '牛肉锅贴'],
    ['巴奴毛肚火锅（新街口店）', '四川菜', '手打虾滑'],
    ['潮汕牛肉火锅', '火锅店', '牛肉丸'],
    ['小馆', '川菜(四川菜)', '宫保鸡丁'],
    ['小馆', '湘菜', '辣椒炒肉'],
    ['小馆', '广东菜', '虾饺'],
    ['小馆', '日本料理', '寿司'],
    ['小馆', '韩国料理', '石锅拌饭'],
    ['小馆', '泰国菜', '冬阴功汤'],
    ['小馆', '意大利餐厅', '披萨'],
    ['小馆', '法国菜', '洋葱汤'],
    ['小馆', '印度菜', '咖喱'],
    ['小馆', '墨西哥菜', '塔可'],
    ['奇利斯美式小餐馆', '餐饮相关', '烤肋排'],
  ])('从 %s 或 %s 获取点单灵感，绝不暗示榜单或现售', (name, tag, dish) => {
    const venue = place(name, '步行 3 分钟', tag)
    const text = visitIdea('food', 4, venue)
    expect(text).toContain(dish)
    expect(text).toMatch(/问问|看看/)
    expect(text).not.toMatch(/必点|现售|招牌|推荐榜|上榜|保证|第[一二三]名/)
    expect(venue.signature).toBeUndefined()
    expect(venue.sourceLabel).toBeUndefined()
  })
  it.each([
    ['霸王茶姬(南京金陵饭店店)', '鲜奶茶'],
    ['喜茶（新街口店）', '柠檬果茶'],
    ['茶颜悦色', '鲜奶茶'],
    ['茶社', '乌龙茶'],
    ['Blue Bottle Coffee', '拿铁'],
    ['街角小酒馆', '无酒精'],
  ])('%s 同时适用饮品和聚餐检索', (name, drink) => {
    for (const scene of ['coffee', 'food'] as const) {
      const suggestion = visitIdea(scene, 3, place(name))
      expect(suggestion).toContain(drink)
      expect(suggestion).toMatch(/问问|看看/)
    }
  })
  it('公开来源的菜名优先，忽略分店地址里的菜系词，信息不足时只建议询问', () => {
    const venue = { ...place('滨寿司', '日料'), signature: ['鹅肝寿司'] }
    const result = visitIdea('food', 2, venue)
    expect(result).toContain('问问今天还有没有鹅肝寿司')
    expect(result).not.toContain('天妇罗')
    const unknown = visitIdea('food', 3, place('小馆(南京大牌档旁店)', '餐饮服务'))
    expect(unknown).toContain('适合 3 人')
    expect(unknown).not.toMatch(/盐水鸭|烤鸭包|美龄粥/)
  })
})

describe('托管解读接口', () => {
  it('只发匿名行程与首选场地，不发凭证、出发地、姓名、来源链接或轨迹', async () => {
    vi.stubGlobal('fetch', async (url: URL, options: RequestInit) => {
      expect(url.href).toBe('https://proxy.example.org/api/explain')
      expect(options.credentials).toBe('omit')
      expect(new Headers(options.headers).has('Authorization')).toBe(false)
      const raw = String(options.body)
      expect(raw).not.toMatch(/PRIVATE|example.org|仙林大学城|阿橘|118\.784|path/)
      const data = JSON.parse(raw)
      expect(data.groupSize).toBe(4)
      expect(data.places).toHaveLength(1)
      expect(data.places[0].signature).toEqual(first.signature)
      expect(data.visitIdea).toContain('锅贴')
      return Response.json({ sentences: reply })
    })
    expect(await generateExplanation(settings, hub, preset, [first, first], 'food')).toEqual(reply)
  })

  it('密钥优先于托管接口，用户自有模型收到中文场景说明', async () => {
    vi.stubGlobal('fetch', async (url: URL, options: RequestInit) => {
      expect(url.hostname).toBe('api.openai.com')
      expect(new Headers(options.headers).get('Authorization')).toBe('Bearer test-model')
      const body = JSON.parse(String(options.body))
      expect(body.messages[0].content).toContain('绝不保证今天在售')
      return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] })
    })
    expect(
      await generateExplanation({ ...settings, llmKey: 'test-model' }, hub, preset, [first], 'food'),
    ).toEqual(reply)
  })

  it('模型给错聚会位置、步行距离、菜名或保证在售时，拒绝该结果并交给规则兜底', async () => {
    for (const sentences of [
      ['来北京集合。', reply[1], reply[2]],
      [reply[0], '步行 1210 米。', reply[2]],
      [reply[0], reply[1], '到了示例小馆(东门店)先问问有没有别的菜。'],
      [reply[0], reply[1], '示例小馆(东门店)保证有锅贴。'],
    ]) {
      vi.stubGlobal('fetch', async () => Response.json({ sentences }))
      await expect(generateExplanation(settings, hub, preset, [first], 'food')).rejects.toThrow()
    }
  })
})
