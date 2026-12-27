import { afterEach, expect, it, vi } from 'vitest'
import { displayedPaths, routeDrawing, type Trace } from '../src/components/routeDrawing'
import type { Member, Point } from '../src/types'

afterEach(() => {
  vi.unstubAllGlobals()
})

it.each([11, 13.5, 16])('高德缩放级别 %s 的共线路段保持像素间距，起终点与导航一致', (zoom) => {
  const west: Point = [118.7, 32.05]
  const east: Point = [118.8, 32.05]
  const group: Trace[] = Array.from({ length: 6 }, (_, owner) => ({
    owner,
    points: owner % 2 ? [east, west] : [west, east],
  }))
  const original = structuredClone(group)
  const gap = 6.2
  const display = displayedPaths(group, zoom, gap)
  const middle = display.map((path, i) => {
    expect(path[0]).toEqual(original[i].points[0])
    expect(path.at(-1)).toEqual(original[i].points[1])
    const [lng, lat] = path[Math.floor(path.length / 2)]
    expect(lng).toBeCloseTo(118.75, 7)
    return (256 * 2 ** zoom * Math.asinh(Math.tan((lat * Math.PI) / 180))) / (2 * Math.PI)
  })
  for (let i = 1; i < middle.length; i++) expect(Math.abs(middle[i] - middle[i - 1])).toBeCloseTo(gap, 4)
  expect(group).toEqual(original)
})

function drawing(data: Trace[], bounds = true) {
  const view = { zoom: 19, lng: 118.775, lat: 32.05 }
  const counters = { paths: 0, options: 0, vertices: 0, views: 0 }
  const map = {
    getZoom: () => view.zoom,
    getBounds: bounds
      ? () => {
          counters.views++
          const scale = 360 / (256 * 2 ** view.zoom)
          return {
            getSouthWest: () => ({ lng: view.lng - 800 * scale, lat: view.lat - 450 * 0.848 * scale }),
            getNorthEast: () => ({ lng: view.lng + 800 * scale, lat: view.lat + 450 * 0.848 * scale }),
          }
        }
      : undefined,
  }
  class Polyline {
    path: Point[]
    constructor(options: { path: Point[] }) {
      this.path = options.path
    }
    setPath(path: Point[]) {
      this.path = path
      counters.paths++
      counters.vertices += path.length
    }
    setOptions() {
      counters.options++
    }
  }
  const members = Array.from({ length: 6 }, () => ({ color: '#FF6B6B' }) as Member)
  const { paint, overlays, projectedPaths } = routeDrawing({ Polyline }, map, data, members, () => {})
  const path = (trace: number): Point[] => overlays[2 * trace + 1].path
  return { view, counters, path, paint, projectedPaths }
}

function pair(points: Point[]): Trace[] {
  return [
    { owner: 0, points },
    { owner: 1, points: [...points].reverse() },
  ]
}

function gapAtCenter(a: Point[], b: Point[], zoom: number) {
  function centerY(points: Point[]) {
    const lat = points[Math.floor(points.length / 2)][1]
    return (256 * 2 ** zoom * Math.asinh(Math.tan((lat * Math.PI) / 180))) / (2 * Math.PI)
  }
  return Math.abs(centerY(a) - centerY(b))
}

it('只采样可见长边，端点均在屏外时仍正确分流，保留原始导航坐标', () => {
  const data = pair([
    [118.4, 32.05],
    [119.1, 32.05],
  ])
  const original = structuredClone(data)
  const { view, path, paint, counters, projectedPaths } = drawing(data)
  const projected = projectedPaths()
  expect(projected[0][0][0]).toBeCloseTo((118.4 * Math.PI) / 180, 10)
  expect(projected[0][0][1]).toBeCloseTo(-Math.asinh(Math.tan((32.05 * Math.PI) / 180)), 10)
  paint(-1)
  for (const i of [0, 1]) {
    expect(path(i).length).toBeLessThan(600)
    expect(path(i)[0]).toBe(data[i].points[0])
    expect(path(i).at(-1)).toBe(data[i].points[1])
  }
  expect(gapAtCenter(path(0), path(1), view.zoom)).toBeCloseTo(6.2, 4)
  paint(-1)
  view.lng += 0.0001
  view.zoom += 0.02
  paint(-1)
  expect(counters.paths).toBe(4)
  view.lng += 0.05
  paint(-1)
  expect(counters.paths).toBe(8)
  expect(path(0)[Math.floor(path(0).length / 2)][0]).toBeCloseTo(view.lng, 6)
  view.lat += 0.1
  paint(-1)
  expect(path(0)).toBe(data[0].points)
  expect(path(1)).toBe(data[1].points)
  expect(counters.options).toBe(0)
  expect(projectedPaths()).toBe(projected)
  expect(data).toEqual(original)
})

it('重复进出视口的轨迹保留所有屏外转折，不把两次入画的路段连接起来', () => {
  const data = pair([
    [118.73, 32.05],
    [118.8, 32.05],
    [118.8, 32.0503],
    [118.73, 32.0503],
  ])
  const { paint, path } = drawing(data)
  paint(-1)
  for (const i of [0, 1]) {
    const raw = data[i].points
    const line = path(i)
    expect(line.filter((point) => raw.includes(point))).toEqual(raw)
    const middle = line.indexOf(raw[1])
    expect(middle).toBeGreaterThan(10)
    expect(line[middle + 1]).toBe(raw[2])
    expect(line.length - middle).toBeGreaterThan(10)
  }
})

it('未重叠分段不重传，单人聚焦切换只更新相关样式，恢复时使用原分流缓存', () => {
  const data = pair([
    [118.7, 32.05],
    [118.8, 32.05],
  ])
  data.push({
    owner: 2,
    points: [
      [118.7, 32.0505],
      [118.8, 32.0505],
    ],
  })
  const { paint, path, counters, view } = drawing(data)
  paint(-1)
  const split = path(0)
  expect(counters.paths).toBe(4)
  expect(path(2)).toBe(data[2].points)
  paint(0)
  expect(path(0)).toBe(data[0].points)
  expect(counters.paths).toBe(8)
  expect(counters.options).toBe(6)
  paint(1)
  expect(counters.options).toBe(10)
  for (const zoom of [20, 17, 16, 19]) {
    view.zoom = zoom
    paint(1)
  }
  expect(counters.views).toBe(1)
  expect(counters.paths).toBe(8)
  expect(counters.options).toBe(10)
  paint(-1)
  expect(path(0)).toBe(split)
  expect(counters.paths).toBe(12)
  expect(counters.options).toBe(16)
})

it('手机断点改变间距，无视野信息时仍分流，单一成员无需更新路径', () => {
  vi.stubGlobal('window', { innerWidth: 1440 })
  const data = pair([
    [118.7745, 32.05],
    [118.7755, 32.05],
  ])
  const { paint, path, view, counters } = drawing(data, false)
  paint(-1)
  expect(gapAtCenter(path(0), path(1), view.zoom)).toBeCloseTo(6.2, 4)
  vi.stubGlobal('window', { innerWidth: 390 })
  paint(-1)
  expect(gapAtCenter(path(0), path(1), view.zoom)).toBeCloseTo(5.2, 4)
  expect(counters.options).toBe(4)
  const one = drawing(data.map(({ points }) => ({ points, owner: 0 })))
  one.paint(-1)
  one.view.zoom++
  one.paint(-1)
  expect(one.counters).toEqual({ paths: 0, options: 0, vertices: 0, views: 0 })
})

it('高倍连续缩放基准：6 条各 1001 个点，4 人共线、2 人独立，全览及单人各 14 帧', () => {
  const data: Trace[] = Array.from({ length: 6 }, (_, owner) => ({
    owner,
    points: Array.from({ length: 1001 }, (_, i) => [
      118.65 + (0.25 * (owner % 2 ? 1000 - i : i)) / 1000,
      32.05 + (owner > 3 ? 0.01 * (owner - 3) : 0),
    ]),
  }))
  const { paint, view, counters } = drawing(data)
  const levels = [16, 16.02, 17, 17.02, 18, 18.02, 19, 19.02, 20, 20.02, 19, 18, 17, 16]
  function zoomSequence(active: number) {
    for (const zoom of levels) {
      view.zoom = zoom
      paint(active)
    }
  }
  zoomSequence(-1)
  expect(counters.paths).toBeLessThanOrEqual(72)
  expect(counters.vertices).toBeLessThan(120000)
  expect(counters.options).toBe(0)
  paint(0)
  const focused = { ...counters }
  zoomSequence(0)
  expect(counters).toEqual(focused)
})
