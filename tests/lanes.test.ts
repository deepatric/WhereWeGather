import { describe, expect, it } from 'vitest'
import { separateRoutes } from '../src/engine/lanes'
import type { Point } from '../src/types'

function trace(owner: number, ...points: Point[]) {
  return { owner, points }
}
function yAt(points: Point[], x: number) {
  for (let i = 1; i < points.length; i++) {
    const [a, y] = points[i - 1],
      [b, z] = points[i]
    if (a !== b && Math.min(a, b) <= x && x <= Math.max(a, b)) return y + ((x - a) / (b - a)) * (z - y)
  }
  throw new Error('Missing screen position')
}

describe('共线路线分流', () => {
  it('反向、采样密度不同的多人在同一路段等距并排，两端固定，输入顺序不影响结果', () => {
    const traces = [
      trace(3, [0, 0], [120, 0]),
      trace(1, [120, 0], [93, 0], [35, 0], [0, 0]),
      trace(5, [120, 0], [0, 0]),
      trace(0, [0, 0], [60, 0], [120, 0]),
    ]
    const original = structuredClone(traces)
    const output = separateRoutes(traces, 5)
    expect(output).toHaveLength(traces.length)
    for (const [i, line] of output.entries()) {
      expect(line[0]).toEqual(traces[i].points[0])
      expect(line.at(-1)).toEqual(traces[i].points.at(-1))
      expect(Math.abs(yAt(line, 4))).toBeLessThan(Math.abs(yAt(line, 60)))
    }
    for (const x of [20, 60, 98]) {
      expect(output.map((line) => yAt(line, x)).sort((a, b) => a - b)).toEqual([-7.5, -2.5, 2.5, 7.5])
    }
    expect(traces).toEqual(original)
    expect(separateRoutes([...traces].reverse(), 5).reverse()).toEqual(output)
  })
  it('近似平行且已有偏移时围绕道路中线分开，保持原来的上下顺序', () => {
    const [a, b] = separateRoutes([trace(0, [0, 12], [144, 12]), trace(1, [0, 10], [80, 10], [144, 10])], 6)
    expect(yAt(a, 70)).toBeCloseTo(14)
    expect(yAt(b, 70)).toBeCloseTo(8)
    const [c, d] = separateRoutes([trace(0, [0, 0], [140, 0]), trace(1, [140, 3], [0, 1])], 5)
    expect(yAt(d, 70) - yAt(c, 70)).toBeCloseTo(5, 1)
  })
  it('三条极接近的线不会因两两比较容差而挤进同一个位置', () => {
    const traces = [0, 0.7, 1.4].map((y, i) => trace(2 - i, [0, y], [120, y]))
    const centers = separateRoutes(traces, 5).map((line) => yAt(line, 60))
    expect(centers[1] - centers[0]).toBeCloseTo(5)
    expect(centers[2] - centers[1]).toBeCloseTo(5)
  })
  it('局部共线只在附近过渡，保留分段及轨道断点，不连接两侧空白', () => {
    const traces = [trace(0, [0, 0], [300, 0]), trace(1, [35, 0], [100, 0]), trace(1, [180, 0], [240, 0])]
    const [long, first, second] = separateRoutes(traces, 5)
    expect(first.at(-1)).toEqual([100, 0])
    expect(second[0]).toEqual([180, 0])
    expect(yAt(first, 70) - yAt(long, 70)).toBeCloseTo(5)
    expect(yAt(second, 210) - yAt(long, 210)).toBeCloseTo(5)
    for (const x of [10, 140, 290]) expect(yAt(long, x)).toBe(0)
    for (let i = 1; i < long.length; i++) expect(Math.abs(long[i][1] - long[i - 1][1])).toBeLessThan(1)
  })
  it('同成员多个重叠段只占一个位置，重复点不会导致无效数值', () => {
    const same = [trace(1, [0, 0], [0, 0], [90, 0]), trace(1, [90, 0], [0, 0])]
    expect(separateRoutes(same, 5)).toEqual(same.map((t) => t.points))
    const [a, b, c] = separateRoutes([...same, trace(2, [0, 0], [90, 0])], 5)
    expect(yAt(a, 45)).toBeCloseTo(yAt(b, 45))
    expect(Math.abs(yAt(c, 45) - yAt(a, 45))).toBeCloseTo(5)
    expect(a.flat().every(Number.isFinite)).toBe(true)
  })
  it('真正的交叉路口与尾首相接不分流，宽间距平行路线不动', () => {
    const traces = [
      trace(0, [0, 0], [100, 0]),
      trace(1, [50, -50], [50, 50]),
      trace(2, [100, 0], [150, 0]),
      trace(3, [0, 18], [100, 18]),
      trace(4, [30, -20], [70, 20]),
    ]
    expect(separateRoutes(traces, 5)).toEqual(traces.map((t) => t.points))
  })
  it('反向共线的转弯轨迹保持连续的侧向偏移', () => {
    const [a, b] = separateRoutes(
      [trace(1, [0, 0], [60, 0], [60, 60]), trace(2, [60, 60], [60, 15], [60, 0], [10, 0], [0, 0])],
      5,
    )
    expect(yAt(b, 30) - yAt(a, 30)).toBeCloseTo(5)
    const swap = (points: Point[]) => points.map(([x, y]): Point => [y, x])
    expect(yAt(swap(a), 30) - yAt(swap(b), 30)).toBeCloseTo(5)
  })
  it('空段、单点、零长度段及关闭分流时保持原样', () => {
    const traces = [trace(1), trace(2, [9, 8]), trace(4, [5, 0], [5, 0]), trace(0, [0, 0], [10, 0])]
    for (const gap of [0, NaN, -5, 5])
      expect(separateRoutes(traces, gap)).toEqual(traces.map((t) => t.points))
    expect(separateRoutes([], 5)).toEqual([])
  })
  it('大世界坐标下无需分配全图网格，保留密集采样并限制新增点数', () => {
    const x = 1e8,
      y = -2e8
    const road: Point[] = Array.from({ length: 10001 }, (_, i) => [x + i * 1000, y])
    const output = separateRoutes([{ owner: 0, points: road }, trace(1, [x, y], [x + 1e7, y])], 5)
    expect(output[0].length).toBeGreaterThanOrEqual(road.length)
    expect(output[1].length).toBeLessThan(13000)
    expect(yAt(output[1], x + 5e6) - yAt(output[0], x + 5e6)).toBeCloseTo(5)
  })
})
