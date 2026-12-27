import { describe, expect, it } from 'vitest'
import { demoVenues, preset } from '../src/data/demo'
import { demoPlan, explain } from '../src/engine'
import { directionsUrl, navUrl, renderReport, type ReportData } from '../src/report/template'

function fixture(): ReportData {
  const members = structuredClone(preset)
  const plan = demoPlan(members, 'food', 'fair')
  const candidate = plan.candidates[0]
  const venues = demoVenues(candidate, plan.scene)
  return {
    ...plan,
    ai: false,
    candidate,
    venues,
    created: '2026 年 12 月 27 日 18:30',
    explanation: explain(candidate, members, venues, plan.scene),
  }
}

describe('离线聚会方案书', () => {
  it('内联表格、耗时图、二维码和打印样式，页面加载无需外部资源', () => {
    const data = fixture()
    const html = renderReport(data)
    expect(html).toMatch(/^<!doctype html>/i)
    expect(html).not.toMatch(/<(script|img|link|iframe)\b|@import|url\(/i)
    expect(html).toContain('@page{size:A4')
    expect(html).toContain('集合点高德导航二维码')
    expect(html).toContain(data.created)
    expect(html).toContain('本地规则生成')
    expect(html).toContain('点菜')
    for (const sentence of data.explanation) expect(html).toContain(sentence)
    expect(html.match(/<th scope="row"/g)).toHaveLength(4)
    expect(html.match(/<div class="track">/g)).toHaveLength(4)
    expect(html.match(/<article>/g)).toHaveLength(3)
    expect(html.match(/href="https:\/\/uri.amap.com\/marker/g)).toHaveLength(4)
    expect(html).toContain('示例券')
    expect(html).toContain('优惠不可核销')
    for (const member of data.members) {
      expect(html).toContain(member.origin.name)
      expect(html).not.toContain(member.origin.point.join(','))
    }
  })

  it('标记 AI 生成，引用公开资料中的菜名，报告不含商家外部网址', () => {
    const data = fixture()
    Object.assign(data.venues[0], {
      sourceLabel: '公开报道 · 地方小吃',
      sourceUrl: 'https://example.org/food',
      signature: ['牛肉锅贴', '鲜肉小馄饨'],
    })
    const html = renderReport({ ...data, ai: true })
    expect(html).toContain('AI 生成')
    expect(html).toContain('公开报道 · 地方小吃')
    expect(html).toContain('牛肉锅贴、鲜肉小馄饨')
    expect(html).not.toContain('example.org')
  })

  it('对所有不可信文本转义，CSS 颜色仅允许十六进制值', () => {
    const data = fixture()
    const bad = `"><script>throw 1</script><b a='&`
    Object.assign(data.members[0], {
      name: bad,
      emoji: bad,
      color: 'red;background:url(https://bad.example)',
    })
    Object.assign(data.venues[0], { name: bad, tags: [bad], coupon: bad })
    data.candidate.name = bad
    data.created = bad
    data.city = bad
    data.explanation = [bad, bad, bad]
    const html = renderReport(data)
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('bad.example')
    expect(html).toContain('--tone:#6C46F8')
    expect(html).toContain('&quot;&gt;&lt;script&gt;throw 1&lt;/script&gt;&lt;b a=&#39;&amp;')
    expect(html).toContain("default-src 'none'")
  })

  it('真实检索为空时保留集合点，不补造示例排名或优惠', () => {
    const data = fixture()
    const html = renderReport({
      ...data,
      live: true,
      venues: [],
      explanation: explain(data.candidate, data.members, [], data.scene),
    })
    expect(html).toContain('附近暂未找到')
    expect(html).not.toMatch(/扫街榜|示例券|演示沙盘|<article>/)
    expect(html.match(/href="https:\/\/uri.amap.com\/marker/g)).toHaveLength(1)
    expect(html.match(/href="https:\/\/uri.amap.com\/navigation/g)).toHaveLength(4)
    expect(html).not.toContain('from=')
  })

  it('成员路线保留出行方式，报告让手机自行定位', () => {
    const { candidate, members } = fixture()
    for (const [mode, expected] of [
      ['transit', 'bus'],
      ['walking', 'walk'],
      ['riding', 'ride'],
      ['driving', 'car'],
    ] as const) {
      const url = new URL(directionsUrl(candidate, mode))
      expect(url.searchParams.get('mode')).toBe(expected)
      expect(url.searchParams.has('from')).toBe(false)
      const local = new URL(directionsUrl(candidate, mode, members[0].origin))
      expect(local.searchParams.get('from')).toContain(members[0].origin.point.join(','))
    }
  })

  it('高德链接保留经纬度顺序，编码特殊字符，拒绝无效坐标', () => {
    const name = '南京 A&B + 测试 / #?&callnative=0'
    const url = new URL(navUrl({ name, point: [118.784136, 32.041806] }))
    expect(url.origin + url.pathname).toBe('https://uri.amap.com/marker')
    expect(url.searchParams.get('position')).toBe('118.784136,32.041806')
    expect(url.searchParams.get('name')).toBe(name)
    expect(url.searchParams.getAll('callnative')).toEqual(['1'])
    expect(() => navUrl({ name, point: [NaN, 0] })).toThrow()
    expect(() => navUrl({ name, point: [0, 91] })).toThrow()
  })
})
