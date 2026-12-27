import type { Candidate, Hub, Point, Preference, Route, Venue } from '../types'

export function distanceMeters([lon, lat]: Point, [lng, latitude]: Point) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((latitude - lat) * rad) / 2) ** 2 +
    Math.cos(latitude * rad) * Math.cos(lat * rad) * Math.sin(((lng - lon) * rad) / 2) ** 2
  return Math.round(12_742_000 * Math.asin(Math.min(1, Math.sqrt(h))))
}

// City-scale arithmetic centroid in the same coordinate system as the input.
export function centroid(points: Point[]): Point {
  if (!points.length) throw new Error('缺少出发点')
  const [x, y] = points.reduce<Point>(([a, b], [x, y]) => [a + x, b + y], [0, 0])
  return [x / points.length, y / points.length]
}

export function evaluate(hub: Hub, routes: Route[], pref: Preference): Candidate {
  if (
    !routes.length ||
    routes.some(
      (r) => !Number.isFinite(r.minutes) || r.minutes < 0 || !Number.isFinite(r.transfers) || r.transfers < 0,
    )
  )
    throw new Error('缺少有效的通勤数据')
  const times = routes.map((r) => r.minutes)
  const min = Math.min(...times)
  const max = Math.max(...times)
  const sum = times.reduce((a, b) => a + b, 0)
  const mean = sum / times.length
  const variance = times.reduce((a, t) => a + (t - mean) ** 2, 0) / times.length
  const sigma = Math.sqrt(variance)
  const transfers = routes.reduce((a, r) => a + r.transfers, 0) / routes.length

  // 换乘的额外体力成本折合 4 分钟。分数与排序偏好分开，切换偏好仍能横向比较。
  // 每 5 分钟综合成本和每 10 分钟²的方差各扣 1 分，拉开少数人远途的方案。
  const base = 0.3 * mean + 0.25 * max + 0.45 * sigma + 4 * transfers
  const score = Math.max(0, Math.round(100 - base / 5 - variance / 10))
  // 路线以整数分钟计，次级指标压到 [0,1)，保证公平/省时模式严格优先极差/总耗时。
  const tie = base / (1 + base)
  const cost =
    pref === 'fair' ? max - min + tie : pref === 'fast' ? sum + tie : 0.5 * base + (100 - hub.popularity)
  return { ...hub, routes, mean, max, min, sigma, score, cost }
}

export function rankVenues(venues: Venue[]): Venue[] {
  // 800 m 边缘仍保留一半的顺路权重。合作权益不参与评分。
  const value = (v: Venue) => (1 - v.distance / 1600) * v.popularity * v.fit
  return venues
    .filter((v) => v.distance >= 0 && v.distance <= 800)
    .sort((a, b) => value(b) - value(a) || a.distance - b.distance)
}
