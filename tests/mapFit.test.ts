import { describe, expect, it } from 'vitest'
import { fitMap, type FitOptions } from '../src/engine/mapFit'
import type { Point } from '../src/types'

const nanjing: Point[] = [
  [118.930524, 32.098725], // 仙林大学城
  [118.783724, 32.058958], // 鼓楼
  [118.721449, 31.995471], // 河西
  [118.791072, 32.023567], // 夫子庙
  [118.784136, 32.041806], // 新街口
]

// Verify the actual marker positions in pixels, independently of the fit calculation.
function bounds(points: Point[], options: FitOptions, camera = fitMap(points, options)) {
  const { width, height } = options
  const { center, zoom } = camera
  const pixels = 256 * 2 ** zoom
  const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)
  const xs = points.map(([lng]) => width / 2 + ((lng - center[0]) * pixels) / 360)
  const ys = points.map(([, lat]) => height / 2 + (y(center[1]) - y(lat)) * pixels)
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
}

describe('fitMap', () => {
  it('fits 173px desktop labels between floating cards in CSS pixels at 150% display scaling', () => {
    const options = { width: 1705, height: 817, left: 402, right: 402 }
    const camera = fitMap(nanjing, options)
    expect(camera.zoom).toBeGreaterThan(12)
    expect(camera.zoom).toBeLessThan(13)
    const box = bounds(nanjing, options)
    expect(box.left).toBeGreaterThanOrEqual(402 + 94)
    expect(box.right).toBeLessThanOrEqual(1705 - 402 - 94)
    expect(box.top).toBeGreaterThanOrEqual(74 + 36)
    expect(box.bottom).toBeLessThanOrEqual(817 - 118 - 36)
    expect(bounds(nanjing, options, { ...camera, zoom: camera.zoom + 0.01 }).right).toBeGreaterThan(
      1705 - 402 - 94,
    )
  })

  it('rounds outwards on integer-only renderers when rounding to nearest hides 仙林大学城', () => {
    const options = { width: 1372, height: 808, left: 365, right: 365 }
    const fractional = fitMap(nanjing, options)
    const rounded = { ...fractional, zoom: Math.round(fractional.zoom) }
    expect(bounds(nanjing, options, rounded).right + 173 / 2).toBeGreaterThan(1372 - 365)
    const fixed = fitMap(nanjing, { ...options, integerZoom: true })
    expect(fixed.zoom).toBe(11)
    expect(bounds(nanjing, options, fixed).right + 94).toBeLessThanOrEqual(1372 - 365)
  })

  it.each([false, true])(
    'centers markers in an asymmetric opening after quantization (integer %s)',
    (integerZoom) => {
      const options = {
        width: 1450,
        height: 820,
        left: 410,
        right: 80,
        top: 40,
        bottom: 208,
        labelX: 102,
        labelY: 42,
        integerZoom,
      }
      const box = bounds(nanjing, options)
      expect((box.left + box.right) / 2).toBeCloseTo((1450 + 410 - 80) / 2, 6)
      expect((box.top + box.bottom) / 2).toBeCloseTo((820 + 40 - 208) / 2, 6)
      expect(box.left).toBeGreaterThanOrEqual(410 + 102)
      expect(box.right).toBeLessThanOrEqual(1450 - 80 - 102)
      expect(box.top).toBeGreaterThanOrEqual(40 + 42)
      expect(box.bottom).toBeLessThanOrEqual(820 - 208 - 42)
    },
  )

  it('limits ultrawide views by Mercator height even when the longitude is identical', () => {
    const options = { width: 3800, height: 520, top: 0, bottom: 0, labelY: 40 }
    const points: Point[] = [
      [117, 42],
      [117, 52],
    ]
    const camera = fitMap(points, options)
    expect(camera.center[1]).toBeGreaterThan(47)
    const box = bounds(points, options)
    expect(box.top).toBeGreaterThanOrEqual(40)
    expect(box.bottom).toBeLessThanOrEqual(480)
    expect(box.bottom - box.top).toBeGreaterThan(436)
  })

  it('keeps mobile markers clear of the top controls and bottom sheet', () => {
    const box = bounds(nanjing, { width: 390, height: 320 })
    expect(box.left).toBeGreaterThanOrEqual(76)
    expect(box.right).toBeLessThanOrEqual(390 - 76)
    expect(box.top).toBeGreaterThanOrEqual(52 + 26)
    expect(box.bottom).toBeLessThanOrEqual(320 - 82 - 26)
  })

  it('uses a bounded close-up for coincident origins and ignores unusable points', () => {
    const points: Point[] = [nanjing[0], nanjing[0], [NaN, Infinity]]
    const options = { width: 1500, height: 750, top: 0, bottom: 0 }
    const { center, zoom } = fitMap(points, options)
    expect(zoom).toBe(15)
    expect(center[0]).toBeCloseTo(nanjing[0][0], 8)
    expect(center[1]).toBeCloseTo(nanjing[0][1], 8)
    expect(fitMap(points, { ...options, maxZoom: 14.7, integerZoom: true }).zoom).toBe(14)
    expect(fitMap([], options)).toEqual({ center: [0, 0], zoom: 3 })
  })

  it('does not produce NaN while the container is collapsed or at the poles', () => {
    const result = fitMap(
      [
        [20, 90],
        [30, -90],
      ],
      { width: 0, height: 0, minZoom: 3.4, integerZoom: true },
    )
    expect(result.zoom).toBe(4)
    expect(result.center.every(Number.isFinite)).toBe(true)
  })
})
