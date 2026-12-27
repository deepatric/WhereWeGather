import type { Point, Route } from '../types'

const samples = 12
export function offset([x, y]: Point, angle: number, meters: number): Point {
  return [
    x + (Math.cos(angle) * meters) / (111200 * Math.cos((y * Math.PI) / 180)),
    y + (Math.sin(angle) * meters) / 111200,
  ]
}

// Demo walking speed and road detour match the sandbox route estimator.
export function demoReach(center: Point, minutes = 10): Point[] {
  return Array.from({ length: 48 }, (_, i) => offset(center, (i * Math.PI) / 24, (minutes * 78) / 1.16))
}

// A sparse, on-demand estimate. Sample walking times at a fixed radius,
// then interpolate the distance reachable in 10 minutes in each direction.
// Missing directions are never filled with simulated travel times.
export async function walkingReach(
  center: Point,
  walk: (end: Point) => Promise<Route>,
  signal: AbortSignal,
): Promise<Point[]> {
  const points: Point[] = []
  for (let i = 0; i < samples; i += 3) {
    if (signal.aborted) return []
    const batch = await Promise.allSettled(
      [i, i + 1, i + 2].map(async (k) => {
        const angle = (k * Math.PI * 2) / samples
        const route = await walk(offset(center, angle, 650))
        if (!route.minutes || route.distance < 400) throw new Error('无效步行样本')
        return offset(center, angle, Math.min(800, 6500 / route.minutes))
      }),
    )
    for (const item of batch) if (item.status === 'fulfilled') points.push(item.value)
  }
  return points.length >= 9 ? points : []
}
