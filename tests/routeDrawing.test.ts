import { expect, it } from 'vitest'
import { displayedPaths, type Trace } from '../src/components/routeDrawing'
import type { Point } from '../src/types'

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
