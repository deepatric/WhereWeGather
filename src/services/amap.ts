import { centroid, distanceMeters, rankVenues } from '../engine/metrics'
import type { Hub, Member, Place, Point, Scene, Venue } from '../types'
import { NoData, pointOf, request, service, type LocationValue } from './amapClient'
import { route } from './amapRoutes'

export { loadAMap } from './amapClient'
export { getRoutes } from './amapRoutes'

interface POI {
  name?: string
  district?: string
  cityname?: string
  address?: string
  location?: LocationValue
  type?: string
  rating?: string | number
  cost?: string | number
  biz_ext?: { rating?: string; cost?: string }
  business?: { rating?: string; cost?: string }
}

function toPlace(poi: POI, city: string): Place | undefined {
  const point = pointOf(poi.location)
  const name = poi.name?.trim()
  if (name && point)
    return {
      name,
      point,
      city: poi.cityname || city,
      address: [poi.district, poi.address].filter(Boolean).join(' '),
    }
}

export async function suggest(query: string, city: string): Promise<Place[]> {
  if (!query.trim()) return []
  const api = await service('AutoComplete', { city, citylimit: true, datatype: 'poi' })
  try {
    const result = await request<{ tips?: POI[] }>('输入提示', (done) => api.search(query.trim(), done))
    return (result.tips ?? [])
      .map((tip) => toPlace(tip, city))
      .filter((p): p is Place => Boolean(p))
      .slice(0, 6)
  } catch (error) {
    if (error instanceof NoData) return []
    throw error
  }
}

export async function geocode(query: string, city: string): Promise<Place> {
  const name = query.trim()
  if (!name) throw new Error('请输入出发地点')
  const api = await service('Geocoder', { city })
  try {
    const result = await request<{ geocodes?: { location?: LocationValue; formattedAddress?: string }[] }>(
      '地理编码',
      (done) => api.getLocation(name, done),
    )
    const first = result.geocodes?.[0]
    const point = pointOf(first?.location)
    if (point) return { name, point, address: first?.formattedAddress, city }
  } catch (error) {
    if (!(error instanceof NoData)) throw error
  }
  const tips = await suggest(name, city)
  if (tips.length) return tips[0]
  throw new NoData('没有找到这个地点，请补全地址或在地图上点选')
}

export async function reverse(point: Point, city: string): Promise<Place> {
  const api = await service('Geocoder', { city, extensions: 'all', radius: 100 })
  const result = await request<{ regeocode?: { formattedAddress?: string; pois?: POI[] } }>(
    '逆地理编码',
    (done) => api.getAddress(point, done),
  )
  const address = result.regeocode?.formattedAddress
  const closest = result.regeocode?.pois?.[0]
  if (!address && !closest?.name) throw new NoData('无法识别该地点，请重新选点')
  return { name: closest?.name || address!, point, address, city }
}

type Match = Place & { poi: POI; order: number; meters: number }
async function searchAround(keyword: string, origin: Point, city: string, radius: number): Promise<Match[]> {
  const api = await service('PlaceSearch', { city, citylimit: true, extensions: 'all', pageSize: 20 })
  try {
    const result = await request<{ poiList?: { pois?: POI[] } }>('周边搜索', (done) =>
      api.searchNearBy(keyword, origin, radius, done),
    )
    return (result.poiList?.pois ?? []).flatMap((poi, order) => {
      const place = toPlace(poi, city)
      if (!place) return []
      const meters = distanceMeters(origin, place.point)
      return meters <= radius ? [{ ...place, poi, order, meters }] : []
    })
  } catch (error) {
    if (error instanceof NoData) return []
    throw error
  }
}

function positive(value: unknown) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

function getRating(poi: POI) {
  const rating = positive(poi.rating ?? poi.biz_ext?.rating ?? poi.business?.rating)
  if (rating && rating <= 5) return rating
}

// Popularity is a local heuristic. JS API PlaceSearch does not document an official
// 扫街榜 rank. Never manufacture rank, sponsored tags or coupons from these values.
function popularity({ poi, order }: Match) {
  return Math.round((getRating(poi) ?? 3.5) * 14 + Math.max(0, 30 - order * 1.5))
}

// AMap can return businesses with "商城" in their registered name for a shopping
// center query. Only keep destinations suited to a public rendezvous.
function meetingPlace({ name, poi }: Match) {
  const type = typeof poi.type === 'string' ? poi.type : ''
  if (/停车场|出入口|[A-Z0-9]号?口|卫生间|公交站|公司|营业部|管理处|写字楼/.test(name)) return false
  if (/公司企业|商务写字楼|停车场|出入口|地铁站出入口/.test(type)) return false
  return /地铁站|轨道交通|购物中心|综合商场|商场|百货|商业街|购物广场|商业广场|商业综合体|MALL/i.test(
    name + ' ' + type,
  )
}

export async function findHubs(members: Member[], city: string): Promise<Hub[]> {
  const center = centroid(members.map((m) => m.origin.point))
  const hubs: Hub[] = []
  for (const radius of [4000, 12000]) {
    const matches = (
      await Promise.all(['地铁站', '购物中心'].map((keyword) => searchAround(keyword, center, city, radius)))
    )
      .flat()
      .filter(meetingPlace)
    const ranked = matches
      .map((m) => {
        const neighbors = matches.filter((p) => p !== m && distanceMeters(m.point, p.point) <= 800).length
        const heat = Math.min(100, Math.round(popularity(m) * 0.8 + Math.min(20, 4 * neighbors)))
        return { ...m, popularity: heat, priority: heat - m.meters / 100 }
      })
      .sort((a, b) => b.priority - a.priority)
    for (const { name, point, address, popularity } of ranked) {
      if (hubs.some((h) => h.name === name || distanceMeters(h.point, point) < 600)) continue
      hubs.push({ name, point, address, city, popularity })
      if (hubs.length === 5) break
    }
    if (hubs.length >= 3) break
  }
  if (!hubs.length) throw new NoData('附近没有地铁站或购物中心，请检查城市和出发点')
  return hubs
}

const categories = {
  food: { words: ['餐厅', '火锅'], match: /餐饮|餐厅|餐馆|菜馆|火锅|烤肉|料理/ },
  coffee: { words: ['咖啡', '酒吧'], match: /咖啡|酒吧|清吧|COFFEE|BAR/i },
  shopping: { words: ['购物中心', '商场'], match: /购物中心|商场|百货|商业街|广场|MALL/i },
  games: { words: ['桌游', '剧本杀'], match: /桌游|剧本|密室|棋牌/ },
  park: { words: ['公园'], match: /公园|风景区|绿地|广场|游园/ },
}

export async function nearby(hub: Hub, scene: Scene, city: string): Promise<Venue[]> {
  const category = categories[scene]
  const results = await Promise.all(category.words.map((word) => searchAround(word, hub.point, city, 800)))
  const candidates: Venue[] = []
  for (const m of results.flat()) {
    const { name, address, point, poi, meters } = m
    if (
      /停车场|出入口|卫生间|公交站|地铁站/.test(name) ||
      candidates.some((v) => v.name === name || distanceMeters(v.point, point) < 3)
    )
      continue
    const type = typeof poi.type === 'string' ? poi.type : ''
    if (!category.match.test(name + type)) continue
    const tag = type.split(';').pop()
    candidates.push({
      name,
      point,
      address,
      city,
      distance: meters,
      rating: getRating(poi),
      price: positive(poi.cost ?? poi.biz_ext?.cost ?? poi.business?.cost),
      popularity: popularity(m),
      fit: category.match.test(name) ? 100 : 90,
      tags: tag ? [tag] : [],
    })
  }
  // Straight-line distance is only a prefilter. Use walking routes for the final
  // fence and ranking, leaving out inaccessible POIs rather than guessing distances.
  const shortlist = rankVenues(candidates).slice(0, 8)
  const verified: Venue[] = []
  let failed: unknown
  for (let i = 0; i < shortlist.length && verified.length < 3; i += 4) {
    const batch = await Promise.allSettled(
      shortlist.slice(i, i + 4).map(async (v) => {
        const walk = await route('walking', hub.point, v.point, city)
        const tag = walk.minutes ? '步行 ' + walk.minutes + ' 分钟' : '集合点内'
        return { ...v, distance: walk.distance, tags: [tag, ...v.tags], walkVerified: true }
      }),
    )
    for (const item of batch) {
      if (item.status === 'fulfilled') {
        if (item.value.distance <= 800) verified.push(item.value)
      } else if (!(item.reason instanceof NoData)) failed = item.reason
    }
  }
  if (failed && !verified.length) throw failed
  return rankVenues(verified).slice(0, 3)
}
