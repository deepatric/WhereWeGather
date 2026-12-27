import { describe, expect, it } from 'vitest'
import { centroid, demoPlan, distanceMeters, evaluate, explain, rankVenues } from '../src/engine'
import { demoHubs, demoVenues, metro, places, preset, stations } from '../src/data/demo'
import metroPaths from '../src/data/metroPaths.json'
import type { Mode, Route, Scene } from '../src/types'

const hub = demoHubs[0]
const routes = (...times: number[]): Route[] =>
  times.map((minutes) => ({ minutes, distance: 2000, transfers: 0 }))

describe('空间决策评分', () => {
  it('用总体标准差计算公平分，并且偏好不改变同一方案的分数', () => {
    const times = routes(10, 20, 30, 40)
    const result = evaluate(hub, times, 'fair')
    expect(result).toMatchObject({ min: 10, max: 40, mean: 25 })
    expect(result.sigma).toBeCloseTo(Math.sqrt(125))
    expect(result.score).toBe(83)
    expect(evaluate(hub, times, 'hot').score).toBe(result.score)
    expect(evaluate(hub, times, 'fast').score).toBe(result.score)
  })

  it('避免把远途只分给一人，同时保证严格的极差和总时长优先级', () => {
    const even = routes(25, 25, 25, 25)
    const uneven = routes(10, 10, 10, 60)
    const fair = evaluate(hub, even, 'fair')
    const unfair = evaluate(hub, uneven, 'fair')
    expect(fair.cost).toBeLessThan(unfair.cost)
    expect(fair.score - unfair.score).toBeGreaterThan(35)
    expect(evaluate(hub, uneven, 'fast').cost).toBeLessThan(evaluate(hub, even, 'fast').cost)
  })

  it('同总耗时下惩罚换乘，热度较高的商圈在人气偏好下占优', () => {
    const times = routes(25, 25)
    const transfers = times.map((r) => ({ ...r, transfers: 2 }))
    expect(evaluate(hub, transfers, 'fair').cost).toBeGreaterThan(evaluate(hub, times, 'fair').cost)
    expect(evaluate(hub, transfers, 'fast').score).toBeLessThan(evaluate(hub, times, 'fast').score)
    expect(evaluate(hub, times, 'hot').cost).toBeLessThan(
      evaluate({ ...hub, popularity: 5 }, times, 'hot').cost,
    )
  })

  it('零路程及极端值不越界，未取得的通勤数据不当作零分钟', () => {
    expect(evaluate(hub, routes(0, 0), 'fast').score).toBe(100)
    expect(evaluate(hub, routes(2, 500), 'fast').score).toBe(0)
    for (const input of [routes(), routes(NaN), routes(-1), routes(Infinity)]) {
      expect(() => evaluate(hub, input, 'fair')).toThrow()
    }
  })
})

describe('演示沙盘', () => {
  it('选几何中心附近的 4 个候选点，切换偏好可更新推荐', () => {
    const fair = demoPlan(preset, 'food', 'fair')
    const fast = demoPlan(preset, 'food', 'fast')
    expect(fair.live).toBe(false)
    expect(fair.candidates).toHaveLength(4)
    const best = fair.candidates[0]
    expect(best.name).toBe('新街口')
    expect(best.routes.map((r) => r.minutes)).toEqual([37, 17, 27, 20])
    expect(best.routes.map((r) => r.paths?.length)).toEqual([1, 1, 1, 2])
    expect(best.routes[0].paths?.[0].length).toBeGreaterThan(80)
    expect(best.routes[3].paths?.[0].at(-1)).not.toEqual(best.routes[3].paths?.[1][0])
    expect(best.routes[3].lines).toEqual(['3号线', '2号线'])
    expect(best.routes[3].transfers).toBe(1)
    expect(fast.candidates[0].name).toBe('大行宫')
    expect(fast.candidates[0].mean).toBeLessThan(best.mean)
    const center = centroid(preset.map((m) => m.origin.point))
    const nearest = [...demoHubs].sort(
      (a, b) => distanceMeters(center, a.point) - distanceMeters(center, b.point),
    )
    expect(fair.candidates.map((c) => c.name).sort()).toEqual(
      nearest
        .slice(0, 4)
        .map((c) => c.name)
        .sort(),
    )
  })

  it('离线网络所有相邻站点都有双向轨道数据，轨道方向、站名和位置对应', () => {
    const sections: Record<string, number[][]> = metroPaths.segments
    expect(metroPaths.relations).toHaveLength(8)
    for (const [i, line] of metro.entries()) {
      for (const [j, from] of line.entries()) {
        for (const to of [line[j - 1], line[j + 1]].filter(Boolean)) {
          const segment = sections[`${i + 1}:${from}>${to}`]
          expect(segment.length).toBeGreaterThan(2)
          const start = segment[0]
          const end = segment[segment.length - 1]
          expect(distanceMeters([start[0], start[1]], stations[from])).toBeLessThan(300)
          expect(distanceMeters([end[0], end[1]], stations[to])).toBeLessThan(300)
        }
      }
    }
  })

  it('各起点可达，绘制的所有边均来自轨道数据，不额外补直线', () => {
    const edges = new Set(
      Object.values(metroPaths.segments).flatMap((segment) =>
        segment.slice(1).map((p, i) => `${segment[i]}>${p}`),
      ),
    )
    for (const origin of places) {
      const plan = demoPlan([{ ...preset[0], origin }, preset[1]], 'coffee', 'hot')
      for (const candidate of plan.candidates) {
        const route = candidate.routes[0]
        expect(route.path).toBeUndefined()
        for (const part of route.paths ?? []) {
          expect(part.slice(1).every((p, i) => edges.has(`${part[i]}>${p}`))).toBe(true)
        }
        expect(route.minutes).toBeGreaterThanOrEqual(0)
        expect(route.distance + 5).toBeGreaterThanOrEqual(distanceMeters(origin.point, candidate.point))
      }
    }
    expect(distanceMeters(stations.新街口, stations.大行宫)).toBeCloseTo(1001, -1)
  })

  it('每位成员可独立选择出行模式，限制为 2–6 人', () => {
    const modes: Mode[] = ['driving', 'riding', 'walking', 'transit']
    const members = modes.map((mode, i) => ({ ...preset[i], origin: preset[0].origin, mode }))
    const { candidates } = demoPlan(members, 'games', 'fast')
    expect(candidates[0].routes.every((r) => r.minutes === 0)).toBe(true)
    const candidate = candidates[1]
    expect(candidate.routes).toHaveLength(4)
    const [driving, riding, walking] = candidate.routes
    expect([driving, riding, walking].every((r) => !r.path && !r.paths)).toBe(true)
    expect(driving.minutes).toBeLessThan(riding.minutes)
    expect(riding.minutes).toBeLessThan(walking.minutes)
    expect(() => demoPlan(preset.slice(0, 1), 'games', 'fair')).toThrow()
    expect(() => demoPlan([...preset, ...preset], 'games', 'fair')).toThrow()
  })
})

describe('聚会场地与解读', () => {
  it('覆盖 5 种场景和空列表，始终给出三句解读', () => {
    const scenes: Scene[] = ['food', 'coffee', 'games', 'shopping', 'park']
    const names = new Set<string>()
    for (const scene of scenes) {
      const candidate = demoPlan(preset, scene, 'fair').candidates[0]
      const venues = demoVenues(candidate, scene)
      expect(venues).toHaveLength(3)
      expect(venues.filter((v) => v.coupon)).toHaveLength(1)
      expect(venues.every((v) => distanceMeters(candidate.point, v.point) <= v.distance)).toBe(true)
      names.add(venues[0].name)
      const text = explain(candidate, preset, venues, scene)
      expect(text).toHaveLength(3)
      expect(text[2]).toContain(venues[0].name)
      expect(explain(candidate, preset, [], scene)).toHaveLength(3)
    }
    expect(names.size).toBe(5)
  })
  it('800 m 范围内按顺路度、人气、契合度排序，优惠不插队', () => {
    const sample = demoVenues(hub, 'food')[0]
    const a = { ...sample, distance: 800 }
    const b = { ...sample, distance: 10 }
    const c = { ...sample, distance: 8, fit: 1, coupon: '赠礼' }
    const d = { ...sample, distance: 9, popularity: 15 }
    const input = [a, c, d, { ...sample, distance: 801 }, { ...sample, distance: -1 }, b]
    expect(rankVenues(input)).toEqual([b, a, d, c])
    expect(input[0]).toBe(a)
  })
})
