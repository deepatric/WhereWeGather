import { it, expect } from 'vitest'
import { demoReach, walkingReach } from '../src/engine/reach'
import { distanceMeters } from '../src/engine/metrics'
import type { Point } from '../src/types'
const center: Point = [118.784136, 32.041806]
it('沙盘步行半径与路径估算的速度和绕行系数一致', () => {
  const boundary = demoReach(center)
  expect(boundary).toHaveLength(48)
  expect(boundary.every((pt) => Math.abs(distanceMeters(center, pt) - 672) < 2)).toBe(true)
})
it('实测方向按时间插值，缺少足够样本则隐藏等时圈', async () => {
  const signal = new AbortController().signal
  const circle = await walkingReach(
    center,
    async () => ({ minutes: 13, distance: 880, transfers: 0 }),
    signal,
  )
  expect(circle).toHaveLength(12)
  expect(circle.every((pt) => Math.abs(distanceMeters(pt, center) - 500) < 2)).toBe(true)
  const missing = await walkingReach(
    center,
    async () => {
      throw new Error('service unavailable')
    },
    signal,
  )
  expect(missing).toEqual([])
})
it('取消计算后不再向新方向发起请求', async () => {
  const ctrl = new AbortController()
  let count = 0
  await walkingReach(
    center,
    async () => {
      count++
      ctrl.abort()
      return { minutes: 10, distance: 730, transfers: 0 }
    },
    ctrl.signal,
  )
  expect(count).toBe(3)
})
