import { describe, it, expect } from 'vitest'
import { importListings, listings, matchListing, searchListings } from '../src/services/leaderboard'

const breakfast = { name: '李记清真馆（打钉巷店）', city: '南京市' }
const sample = searchListings('李记清真馆')[0]

describe('南京公开榜单样本', () => {
  it('给出逐店来源和菜品，未从展示顺序推断名次或补写坐标', () => {
    expect(listings.length).toBeGreaterThanOrEqual(30)
    expect(new Set(listings.map((row) => row.district)).size).toBeGreaterThanOrEqual(10)
    for (const row of listings) {
      expect(row.url).toMatch(/^https:\/\//)
      expect(row.dishes.length).toBeGreaterThan(0)
      expect(row.rank).toBeUndefined()
      expect(row.point).toBeUndefined()
      if (row.observed) expect(row.category).toContain('采样')
    }
    expect(importListings(JSON.stringify(listings))).toEqual(listings)
  })

  it('支持行政区、分类、菜名、门牌号、多个关键词与中英文括号', () => {
    expect(searchListings('牛肉锅贴', '秦淮区', '高德扫街榜·早餐王')).toEqual([sample])
    expect(searchListings('李记清真馆（打钉巷店）')).toEqual([sample])
    expect(searchListings('秦淮 2026 锅贴')).toEqual([sample])
    expect(searchListings('打钉巷1号')).toEqual([sample])
    expect(searchListings('牛肉锅贴', '浦口区')).toEqual([])
    expect(searchListings('la mia 披萨')[0].district).toBe('鼓楼区')
  })

  it('仅匹配同城明确门店，保留榜单年份、菜名和出处', () => {
    expect(matchListing(breakfast)).toMatchObject({
      category: '高德扫街榜·早餐王',
      year: 2026,
      dishes: ['牛肉锅贴'],
      source: '南京发布',
    })
    expect(matchListing({ name: breakfast.name, address: '南京市秦淮区评事街打钉巷1号' })).toEqual(sample)
    expect(
      matchListing({ city: '南京', name: '南京大牌档(夫子庙老门东店)', poiId: 'B0H22UIR78' })?.name,
    ).toBe('南京大牌档(老门东店)')
  })

  it('排除同品牌其他分店、城市或区冲突、POI 编号冲突、同名歧义', () => {
    expect(matchListing({ name: breakfast.name })).toBeUndefined()
    expect(matchListing({ ...breakfast, name: '李记清真馆' })).toBeUndefined()
    expect(matchListing({ ...breakfast, name: '李记清真馆(其他店)' })).toBeUndefined()
    expect(matchListing({ ...breakfast, city: '杭州市' })).toBeUndefined()
    expect(matchListing({ ...breakfast, address: '杭州市西湖区' })).toBeUndefined()
    expect(matchListing({ ...breakfast, district: '浦口区' })).toBeUndefined()
    expect(matchListing({ ...breakfast, poiId: 'BINVALID' })).toBeUndefined()
    expect(matchListing(breakfast, [sample, { ...sample, year: 2025 }])).toBeUndefined()
    expect(matchListing({ city: '南京', name: '翠竹小馆' })).toBeUndefined()
  })
})

describe('授权榜单数据适配器', () => {
  it('隔离来源额外字段，在用户提供的数据集中搜索', () => {
    const rows = importListings([{ ...sample, unrelated: true }])
    expect(rows[0]).not.toHaveProperty('unrelated')
    expect(searchListings('李记', '', '', rows)).toEqual(rows)
    expect(searchListings('汤圆', '', '', rows)).toEqual([])
    expect(listings.length).toBeGreaterThan(rows.length)
  })

  it.each([
    { city: '无锡市' },
    { district: '西湖区' },
    { year: '2026' },
    { dishes: [null] },
    { rank: 0 },
    { rank: 1.2 },
    { url: 'javascript:alert(1)' },
    { url: 'https://user:secret@example.com' },
    { point: [32, 118] },
    { point: [NaN, 32] },
    { branch: '其他店' },
    { poiId: 'abc/def' },
  ])('拒绝格式不合规的记录 %o', (fields) => {
    expect(() => importListings([{ ...sample, ...fields }])).toThrow(/第 1 条/)
  })

  it('不允许同年同榜重复记录或非数组数据', () => {
    expect(() => importListings([sample, sample])).toThrow(/重复门店/)
    expect(() => importListings('{}')).toThrow(/数组/)
  })
})
