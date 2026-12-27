import { districts, nanjingListings, type Listing } from '../data/nanjingListings'
export type { Listing } from '../data/nanjingListings'

export const listings = nanjingListings
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s·•]/g, '')
const knownDistricts = Object.keys(districts)
const inNanjing = (city: string) => /^(?:江苏省)?南京市?$/.test(normalize(city))

/** Search the historical catalogue. No position in this array is a ranking. */
export function searchListings(
  query = '',
  district = '',
  category = '',
  rows: readonly Listing[] = listings,
): Listing[] {
  const terms = query.trim().split(/\s+/).map(normalize)
  return rows.filter((row) => {
    if ((district && district !== row.district) || (category && category !== row.category)) return false
    const text = [
      row.name,
      row.poiName,
      row.district,
      row.category,
      row.year,
      row.branch,
      row.address,
      ...row.dishes,
    ]
      .map((value) => normalize(String(value ?? '')))
      .join(' ')
    return terms.every((term) => text.includes(term))
  })
}

interface SearchPoi {
  city?: string
  name: string
  address?: string
  poiId?: string
  district?: string
}

/**
 * Enrich a verified local result only. Do not manufacture POIs/coordinates or
 * promote other branches of a chain using the history of one shop.
 */
export function matchListing(poi: SearchPoi, rows: readonly Listing[] = listings): Listing | undefined {
  const address = normalize(poi.address ?? '')
  if (poi.city ? !inNanjing(poi.city) : !/^(?:江苏省)?南京市/.test(address)) return
  if (/^[\u4e00-\u9fff]{2,7}市[^场]/.test(address) && !/^(?:江苏省)?南京市/.test(address)) return
  const addressDistrict = knownDistricts.find((d) => address.includes(d))
  if (poi.district && addressDistrict && poi.district !== addressDistrict) return
  const district = poi.district || addressDistrict
  const key = normalize(poi.name)
  if (!key) return
  const matches = rows.filter((row) => {
    if (district && district !== row.district) return false
    // Exact full branch name only. No "contains brand" or district-wide matches.
    if (normalize(row.name) !== key && normalize(row.poiName ?? '') !== key) return false
    if (poi.poiId && row.poiId) return poi.poiId === row.poiId
    return Boolean(row.branch || (row.address && address.endsWith(normalize(row.address))))
  })
  return matches.length === 1 ? matches[0] : undefined
}

/** Accept provider data after authorization and conversion to the local schema.
 * Validation is structural only. It cannot prove data licensing or provenance.
 */
export function importListings(payload: unknown): Listing[] {
  const source = typeof payload === 'string' ? JSON.parse(payload) : payload
  if (!Array.isArray(source)) throw new Error('榜单须为 JSON 数组')
  const seen = new Set<string>()
  return source.map((value: unknown, index): Listing => {
    function check(condition: unknown, field: string): asserts condition {
      if (!condition) throw new Error('榜单第 ' + (index + 1) + ' 条的' + field + '无效')
    }
    function text(raw: unknown, field: string): string {
      check(
        typeof raw === 'string' &&
          raw.trim() &&
          !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(raw),
        field,
      )
      return raw.trim()
    }
    check(value && typeof value === 'object' && !Array.isArray(value), '记录')
    const raw = value as Record<string, unknown>
    if (raw.city !== undefined) check(inNanjing(text(raw.city, '城市')), '城市')
    const name = text(raw.name, '店名')
    const district = text(raw.district, '行政区')
    check(knownDistricts.includes(district), '南京行政区')
    const category = text(raw.category, '榜单类别')
    const year = raw.year
    check(typeof year === 'number' && Number.isInteger(year) && year >= 1000 && year <= 9999, '年份')
    check(Array.isArray(raw.dishes), '菜品')
    const dishes = raw.dishes.map((item) => text(item, '菜品'))
    const url = text(raw.url, '出处链接')
    let link: URL
    try {
      link = new URL(url)
    } catch {
      throw new Error('榜单第 ' + (index + 1) + ' 条的出处链接无效')
    }
    check(link.protocol === 'https:' && !link.username && !link.password, '出处链接')
    const row: Listing = { name, district, category, year, dishes, source: text(raw.source, '出处'), url }
    if (raw.observed !== undefined) {
      check(typeof raw.observed === 'boolean', '采样标记')
      row.observed = raw.observed
    }
    if (raw.branch !== undefined) {
      row.branch = text(raw.branch, '分店')
      check(normalize(name).endsWith('(' + normalize(row.branch) + ')'), '分店名称')
    }
    if (raw.address !== undefined) row.address = text(raw.address, '地址')
    if (raw.poiName !== undefined) row.poiName = text(raw.poiName, '高德门店名')
    if (raw.poiId !== undefined) {
      const id = text(raw.poiId, '高德 POI ID')
      check(/^[A-Za-z0-9]+$/.test(id), '高德 POI ID')
      row.poiId = id
    }
    if (raw.rank !== undefined) {
      check(typeof raw.rank === 'number' && Number.isSafeInteger(raw.rank) && raw.rank > 0, '名次')
      row.rank = raw.rank
    }
    if (raw.point !== undefined) {
      check(Array.isArray(raw.point) && raw.point.length === 2, '坐标')
      const [lng, lat] = raw.point
      check(
        Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90,
        '坐标',
      )
      row.point = [lng, lat]
    }
    const key = JSON.stringify([district, year, category, normalize(name)])
    check(!seen.has(key), '重复门店')
    seen.add(key)
    return row
  })
}
