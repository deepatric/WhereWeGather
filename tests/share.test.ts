import { deflateSync, inflateSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { demoVenues, places, preset } from '../src/data/demo'
import { demoPlan, explain } from '../src/engine'
import { readShare, shareUrl } from '../src/report/share'
import { renderReport, type ReportData } from '../src/report/template'
import type { Scene } from '../src/types'

const base = 'https://deepatric.github.io/WhereWeGather/'
function sample(scene: Scene = 'food', count = 4): ReportData {
  const people = [
    ...preset,
    ...preset.slice(0, 2).map((m, i) => ({
      ...m,
      id: String(i + 5),
      name: ['小西瓜', '海星'][i],
      origin: places[5 + i],
    })),
  ]
  const plan = demoPlan(structuredClone(people.slice(0, count)), scene, 'fair')
  const candidate = plan.candidates[0]
  const venues = demoVenues(candidate, scene)
  return {
    ...plan,
    ai: false,
    candidate,
    venues,
    created: '2026年12月27日 18:49',
    explanation: explain(candidate, plan.members, venues, scene),
  }
}

function getHash(data = sample()) {
  return new URL(shareUrl(data, base)).hash
}

function decompress(hash: string) {
  return new TextDecoder().decode(inflateSync(Buffer.from(hash.slice(6), 'base64url')))
}

function compress(json: string) {
  return (
    '#plan=' + Buffer.from(deflateSync(new TextEncoder().encode(json), { level: 9 })).toString('base64url')
  )
}

describe('分享链接', () => {
  it('在 2–6 人及全部场景中可复原同一份报告并可再次分享', () => {
    const scenes: Scene[] = ['food', 'coffee', 'shopping', 'games', 'park']
    for (const [i, scene] of scenes.entries()) {
      const data = sample(scene, i + 2)
      const hash = getHash(data)
      expect(hash).toMatch(/^#plan=[A-Za-z0-9_-]+$/)
      expect((base + hash).length).toBeLessThan(2000)
      const restored = readShare(hash)
      expect(restored).not.toBeNull()
      expect(renderReport(restored!)).toBe(renderReport(data))
      expect(getHash(restored!)).toBe(hash)
    }
  })

  it('白名单不含设置、成员 ID、出发地坐标、详细地址和路径，即使基础 URL 带有查询参数', () => {
    const data = sample()
    Object.assign(data, { settings: { key: 'SECRET_AMAP', llmKey: 'SECRET_LLM' } })
    data.members[0].id = 'PRIVATE_ID'
    data.members[0].origin.address = 'PRIVATE_STREET'
    data.candidate.routes[0].path = [[123.4567, 23.1234]]
    const url = new URL(shareUrl(data, base + '?key=SECRET_QUERY#abc'))
    const raw = decompress(url.hash)
    expect(url.search).toBe('')
    expect(url.hash.startsWith('#plan=')).toBe(true)
    expect(raw).not.toMatch(/SECRET|PRIVATE|123\.4567|23\.1234/)
    for (const m of data.members) {
      expect(raw).toContain(m.origin.name)
      expect(raw).not.toContain(m.origin.point.join(','))
    }
    const restored = readShare(url.hash)!
    expect(restored.members.every((m) => m.origin.point.join(',') === '0,0')).toBe(true)
    expect(restored.candidate.routes.every((r) => !r.path)).toBe(true)
  })

  it('真实模式下不含示例福利，兼容全程步行与缺少店铺信息', () => {
    const data = sample()
    data.live = true
    data.candidate.routes[0].lines = ['全程步行']
    data.venues[0].price = undefined
    data.venues[0].rating = undefined
    const restored = readShare(getHash(data))!
    expect(restored.venues[0].price).toBeUndefined()
    expect(restored.venues.every((v) => v.coupon === undefined)).toBe(true)
    expect(restored.members[0].mode).toBe('walking')
    data.venues = []
    expect(readShare(getHash(data))?.venues).toEqual([])
  })

  it('兼容 v1 历史链接，未记录生成来源时不标注为 AI', () => {
    const data = JSON.parse(decompress(getHash()))
    data[0] = 1
    data.length = 9
    for (const venue of data[7]) venue.length = 8
    const legacy = readShare(compress(JSON.stringify(data)))
    expect(legacy?.candidate.name).toBe('新街口')
    expect(legacy?.ai).toBeUndefined()
    expect(renderReport(legacy!)).toContain('生成来源未记录')
  })

  it('分享保留生成来源、菜名与榜单出处，省略外部链接', () => {
    const data = sample()
    data.ai = true
    Object.assign(data.venues[0], {
      signature: ['鸭血粉丝汤', '小笼包'],
      sourceLabel: '南京美食 · 公开资料',
      sourceUrl: 'https://example.org/food',
    })
    const hash = getHash(data)
    expect(decompress(hash)).not.toContain('example.org')
    const recovered = readShare(hash)!
    expect(recovered.ai).toBe(true)
    expect(recovered.venues[0].signature).toEqual(data.venues[0].signature)
    expect(renderReport(recovered)).toEqual(renderReport(data))
  })

  it('拒绝残缺、追加、非版本格式和压缩前后任一方超限的数据', () => {
    const hash = getHash()
    const json = decompress(hash)
    const tooLarge = compress(json + ' '.repeat(20_000))
    expect(tooLarge.length).toBeLessThan(4096)
    for (const input of [
      '',
      'plan=123',
      '#plan=',
      '#plan=+/=',
      '#plan=ABCD',
      compress('{}'),
      compress('null'),
      hash.slice(0, -3),
      hash + 'AAAAAAAAA',
      '#plan=' + 'A'.repeat(5000),
      tooLarge,
    ]) {
      expect(readShare(input)).toBeNull()
    }
  })

  it('逐层校验版本、枚举、数据类型、人数、颜色、坐标、换乘、距离与超长文本', () => {
    const json = decompress(getHash())
    const edits = [
      [[0], 3],
      [[1], 'constructor'],
      [[2], '__proto__\0'],
      [[3], 'true'],
      [[4], {}],
      [[5, 1], 181],
      [[5, 2], -91],
      [[6], []],
      [[6, 0, 2], '#abc;display:none'],
      [[6, 0, 4], 'a'],
      [[6, 0, 5], -1],
      [[6, 1, 6], 0.5],
      [[7, 0, 3], 801],
      [[7, 0, 4], -10],
      [[7, 1, 5], 6],
      [[7, 0, 6], [{}]],
      [
        [7, 0, 8],
        ['菜', {}],
      ],
      [[7, 0, 9], 'javascript:alert(1)'],
      [[8, 0], 'x'.repeat(301)],
      [[9], '1'],
    ] as const
    for (const [path, newValue] of edits) {
      const value = JSON.parse(json)
      let target = value
      for (const index of path.slice(0, -1)) target = target[index]
      target[path.at(-1)!] = newValue
      expect(readShare(compress(JSON.stringify(value)))).toBeNull()
    }
  })
})
