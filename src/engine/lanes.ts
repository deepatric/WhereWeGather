import type { Point } from '../types'

type Trace = { owner: number; points: Point[] }
type Sample = { owner: number; x: number; y: number; nx: number; ny: number; spacing: number }
type Cell = Map<number, Sample[]>

// Arc length, rather than vertex indices, makes a two-point line comparable
// to the same road returned in the other direction with hundreds of vertices.
function measure({ owner, points }: Trace) {
  const at = [0]
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i]
    at.push(at[i - 1] + Math.hypot(x - points[i - 1][0], y - points[i - 1][1]))
  }
  return { owner, points, at, length: at[at.length - 1], samples: [] as Sample[] }
}

type Line = ReturnType<typeof measure>
function position(line: Line, distance: number): Point {
  const { points, at } = line
  if (distance <= 0) return points[0]
  if (distance >= line.length) return points[points.length - 1]
  let a = 0,
    b = points.length - 1
  while (b - a > 1) {
    const mid = Math.floor((a + b) / 2)
    if (at[mid] <= distance) a = mid
    else b = mid
  }
  const t = (distance - at[a]) / (at[b] - at[a])
  return [points[a][0] + t * (points[b][0] - points[a][0]), points[a][1] + t * (points[b][1] - points[a][1])]
}

function sampleLine(line: Line, step: number, gap: number) {
  if (!line.length || !Number.isFinite(line.length)) return
  const count = 2 * Math.ceil(line.length / (2 * step))
  const spacing = line.length / count
  const radius = Math.min(line.length / 3, Math.max(gap * 1.35, spacing))
  // Choose one orientation for the whole trace, including steep bends. Two
  // reversed copies of the same owner's path must occupy the same lane.
  const last = line.points[line.points.length - 1]
  const dx = last[0] - line.points[0][0]
  const dy = last[1] - line.points[0][1]
  const direction = Math.sign(Math.abs(dx) >= Math.abs(dy) ? dx : dy) || 1
  for (let i = 0; i <= count; i++) {
    const distance = i * spacing
    const [x, y] = position(line, distance)
    const [ax, ay] = position(line, distance - radius)
    const [bx, by] = position(line, distance + radius)
    const length = direction * (Math.hypot(bx - ax, by - ay) || 1)
    line.samples.push({ owner: line.owner, x, y, nx: (ay - by) / length, ny: (bx - ax) / length, spacing })
  }
}

function offset(p: Sample, grid: Map<string, Cell>, cellSize: number, gap: number): number {
  const cx = Math.floor(p.x / cellSize)
  const cy = Math.floor(p.y / cellSize)
  // Count each person at most once, including where their own subpaths meet.
  const matches = new Map<number, { sample: Sample; d2: number; across: number }>()
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) {
      const cell = grid.get(cx + i + ',' + (cy + j))
      if (!cell) continue
      for (const [owner, candidates] of cell) {
        if (owner === p.owner) continue
        for (const q of candidates) {
          if (Math.abs(q.nx * p.nx + q.ny * p.ny) < 0.98) continue
          const dx = q.x - p.x,
            dy = q.y - p.y
          const d2 = dx * dx + dy * dy
          if (d2 >= (matches.get(owner)?.d2 ?? Infinity)) continue
          const across = dx * p.nx + dy * p.ny
          const along = Math.abs(dx * q.ny - dy * q.nx)
          if (Math.abs(across) >= gap || along > q.spacing * 0.55 + gap * 0.1) continue
          matches.set(owner, { sample: q, d2, across })
        }
      }
    }
  if (!matches.size) return 0
  // The lowest owner defines a common direction even for opposite travel.
  // Preserve the order of visibly distinct tracks and use IDs to break ties.
  let reference = p,
    center = 0
  for (const { sample, across } of matches.values()) {
    if (sample.owner < reference.owner) reference = sample
    center += across
  }
  center /= matches.size + 1
  const sign = reference.nx * p.nx + reference.ny * p.ny < 0 ? -1 : 1
  // Quantize around the shared center rather than comparing pairwise with
  // an epsilon: three almost coincident lines must still have a total order.
  const lane = (across: number) => Math.round(((across - center) * sign) / (gap * 0.2))
  const own = lane(0)
  let rank = 0
  for (const { sample, across } of matches.values()) {
    const other = lane(across)
    if (other < own || (other === own && sample.owner < p.owner)) rank++
  }
  return center + sign * (rank - matches.size / 2) * gap
}

function displace(line: Line, shifts: number[], gap: number): Point[] {
  const { points, samples, length, at } = line
  const end = samples.length - 1
  const spacing = samples[0].spacing
  const fade = Math.min(length / 2, gap * 2.5)
  // Average signed offsets along each trace, never the road coordinates.
  // The fade fixes the endpoints of each disconnected piece in place.
  const vectors = samples.map(({ nx, ny }, i): Point => {
    const t = Math.min(1, (Math.min(i, end - i) * spacing) / fade)
    const shift =
      ((shifts[i - 2] ?? 0) +
        2 * (shifts[i - 1] ?? 0) +
        3 * shifts[i] +
        2 * (shifts[i + 1] ?? 0) +
        (shifts[i + 2] ?? 0)) /
      9
    const amount = shift * t * t * (3 - 2 * t)
    return [nx * amount, ny * amount]
  })
  // Retain all original bends, inserting extra points only where lanes move.
  const result = [points[0]]
  let k = 1
  for (let i = 1; i < points.length; i++) {
    while (k < end && k * spacing < at[i]) {
      const [dx, dy] = vectors[k]
      if (
        (dx || dy || vectors[k - 1].some(Boolean) || vectors[k + 1].some(Boolean)) &&
        k * spacing > at[i - 1]
      ) {
        result.push([samples[k].x + dx, samples[k].y + dy])
      }
      k++
    }
    if (at[i] === length || !at[i]) {
      result.push(points[i])
      continue
    }
    const t = Math.max(0, Math.min(1, at[i] / spacing - (k - 1)))
    const [x, y] = points[i]
    result.push([
      x + vectors[k - 1][0] * (1 - t) + vectors[k][0] * t,
      y + vectors[k - 1][1] * (1 - t) + vectors[k][1] * t,
    ])
  }
  return result
}

/** Separate parallel shared roads in screen pixels. Trace boundaries and order are preserved. */
export function separateRoutes(traces: Trace[], gap: number): Point[][] {
  if (!(gap > 0) || !Number.isFinite(gap) || new Set(traces.map((t) => t.owner)).size < 2)
    return traces.map((t) => t.points)
  const lines = traces.map(measure)
  // Bound the work done for long, highly zoomed routes, independent of world origin.
  const step = Math.max(1, gap * 0.6, lines.reduce((sum, line) => sum + line.length, 0) / 24000)
  const size = gap * 1.2 + step
  const grid = new Map<string, Cell>()
  for (const line of lines) {
    sampleLine(line, step, gap)
    for (const p of line.samples) {
      const key = Math.floor(p.x / size) + ',' + Math.floor(p.y / size)
      let cell = grid.get(key)
      if (!cell) grid.set(key, (cell = new Map()))
      let list = cell.get(p.owner)
      if (!list) cell.set(p.owner, (list = []))
      list.push(p)
    }
  }
  return lines.map((line) => {
    const raw = line.samples.map((p) => offset(p, grid, size, gap))
    // A single coincident vertex can be an intersection or a shared terminus.
    const shifts = raw.map((s, i) => (raw[i - 1] || raw[i + 1] ? s : 0))
    return shifts.some(Boolean) ? displace(line, shifts, gap) : line.points
  })
}
