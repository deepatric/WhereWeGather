import type { Candidate, Point, Member } from '../types'
import { separateRoutes } from '../engine/lanes'

// A little more contrast on roads, especially for the yellow and mint members.
const inks: Record<string, string> = {
  '#FF6B6B': '#F35464',
  '#48A0FF': '#347FF2',
  '#FACC15': '#ECA813',
  '#22C59A': '#00AC88',
  '#FB70BC': '#D84EAD',
  '#FF9642': '#F07D2C',
}
export const routeInk = (color: string) => inks[color.toUpperCase()] ?? color
export type Trace = { owner: number; points: Point[] }

export function traces(c: Candidate): Trace[] {
  return c.routes.flatMap((route, owner) =>
    (route.paths ?? []).filter((points) => points.length >= 2).map((points) => ({ owner, points })),
  )
}

// Project once, independently of zoom. Only the display copies inside a
// buffered viewport need lane sampling. All other original vertices remain
// available to AMap during a drag, including bends beyond the viewport.
const rad = Math.PI / 180
const project = ([x, y]: Point): Point => [x * rad, -Math.asinh(Math.tan(y * rad))]
const radius = (zoom: number) => (256 * 2 ** zoom) / (2 * Math.PI)
type Box = { left: number; top: number; right: number; bottom: number }
type Piece = Trace & { index: number; start: number; end: number }

function viewport(map: any): Box | undefined {
  const bounds = map.getBounds?.()
  const sw = bounds?.getSouthWest?.()
  const ne = bounds?.getNorthEast?.()
  if (!sw || !ne) return
  const xy = (p: any) => project([p.lng ?? p.getLng?.() ?? p[0], p.lat ?? p.getLat?.() ?? p[1]])
  const [left, bottom] = xy(sw)
  const [right, top] = xy(ne)
  if (left < right && top < bottom) return { left, right, top, bottom }
}

function expand(box: Box, by: number): Box {
  return { left: box.left - by, top: box.top - by, right: box.right + by, bottom: box.bottom + by }
}

function contains(box?: Box, view?: Box) {
  if (!view || !box) return !view && !box
  return box.left <= view.left && box.top <= view.top && box.right >= view.right && box.bottom >= view.bottom
}

// Clip line segments, not just points. A single long edge can span the
// entire screen with neither endpoint visible. start/end delimit the source
// vertices replaced by this piece, so leaving and re-entering never shortcuts.
function clip(points: Point[], owner: number, index: number, scale: number, box?: Box): Piece[] {
  if (!box)
    return [
      { owner, index, start: 0, end: points.length, points: points.map(([x, y]) => [x * scale, y * scale]) },
    ]
  const { left, top, right, bottom } = box
  const pieces: Piece[] = []
  let line: Piece | undefined
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1]
    const [u, v] = points[i]
    if (
      (x < left && u < left) ||
      (x > right && u > right) ||
      (y < top && v < top) ||
      (y > bottom && v > bottom)
    )
      continue
    const dx = u - x,
      dy = v - y
    let a = 0,
      b = 1
    if (dx) {
      a = Math.max(a, ((dx > 0 ? left : right) - x) / dx)
      b = Math.min(b, ((dx > 0 ? right : left) - x) / dx)
    }
    if (dy) {
      a = Math.max(a, ((dy > 0 ? top : bottom) - y) / dy)
      b = Math.min(b, ((dy > 0 ? bottom : top) - y) / dy)
    }
    if (b <= a) continue
    if (!line || a || line.end !== i) {
      const first: Point = [(x + dx * a) * scale, (y + dy * a) * scale]
      line = { owner, index, start: a ? i : i - 1, end: i, points: [first] }
      pieces.push(line)
    }
    line.points.push([(x + dx * b) * scale, (y + dy * b) * scale])
    line.end = b < 1 ? i : i + 1
    if (b < 1) line = undefined
  }
  return pieces
}

function lanes(data: Trace[], projected: Point[][], scale: number, gap: number, box?: Box) {
  const pieces = projected.flatMap((points, i) => clip(points, data[i].owner, i, scale, box))
  const paths = separateRoutes(pieces, gap)
  const ends = data.map(() => 0)
  const output = data.map((): Point[] => [])
  pieces.forEach(({ points, index, start, end }, i) => {
    if (paths[i] === points) return // separateRoutes reuses every unchanged path
    const raw = data[index].points
    const result = output[index]
    for (let j = ends[index]; j < start; j++) result.push(raw[j])
    for (const [x, y] of paths[i]) result.push([x / scale / rad, Math.atan(Math.sinh(-y / scale)) / rad])
    ends[index] = end
  })
  return output.map((path, i) => {
    const raw = data[i].points
    if (!path.length) return raw
    for (let j = ends[i]; j < raw.length; j++) path.push(raw[j])
    path[0] = raw[0]
    path[path.length - 1] = raw[raw.length - 1]
    return path
  })
}

export function displayedPaths(data: Trace[], zoom: number, gap: number) {
  return lanes(
    data,
    data.map((trace) => trace.points.map(project)),
    radius(zoom),
    gap,
  )
}

const widthAtScreen = () => (typeof window !== 'undefined' && window.innerWidth <= 960 ? 3.6 : 4.6)
function style(width: number, selected: boolean, muted: boolean) {
  const strokeWeight = muted ? width * 0.8 : selected ? width + 1.3 : width
  // All casings below all strokes: a later casing never erases its neighbour.
  return {
    edge: { strokeWeight: strokeWeight + 3.2, strokeOpacity: muted ? 0.34 : 1, zIndex: selected ? 70 : 40 },
    ink: { strokeWeight, strokeOpacity: muted ? 0.18 : 1, zIndex: selected ? 71 : 50 },
  }
}

export function routeDrawing(
  A: any,
  map: any,
  data: Trace[],
  members: Member[],
  toggle: (owner: number) => void,
) {
  let width = widthAtScreen()
  const initial = style(width, false, false)
  const lines = data.map(({ owner, points }) => {
    const common = { path: points, lineJoin: 'round', lineCap: 'round', showDir: false, bubble: true }
    const edge = new A.Polyline({ ...common, ...initial.edge, strokeColor: '#fff' })
    const ink = new A.Polyline({
      ...common,
      ...initial.ink,
      strokeColor: routeInk(members[owner].color),
      cursor: 'pointer',
    })
    ink.on?.('click', () => toggle(owner))
    return { owner, edge, ink, path: points, selected: false, muted: false }
  })
  const multiple = new Set(data.map(({ owner }) => owner)).size > 1
  let projected: Point[][] | undefined
  const projectedPaths = () => (projected ??= data.map(({ points }) => points.map(project)))
  let last: { zoom: number; width: number; area?: Box; paths: Point[][] } | undefined
  function separated(width: number) {
    const zoom = map.getZoom?.() ?? 12
    const view = viewport(map)
    // Keep lane spacing within 0.27 CSS px while ignoring fractional jitter.
    if (last && last.width === width && Math.abs(last.zoom - zoom) < 0.06 && contains(last.area, view))
      return last.paths
    const scale = radius(zoom)
    // Reuse on short pans. Leave another 80px for lane fades outside this
    // reuse area, so artificial cut endpoints can never be seen at rest.
    const area = view && expand(view, 192 / scale)
    const paths = lanes(data, projectedPaths(), scale, width + 1.6, area && expand(area, 80 / scale))
    last = { zoom, width, area, paths }
    return paths
  }
  function paint(active: number) {
    if (!lines.length) return
    const nextWidth = widthAtScreen()
    const paths = active < 0 && multiple ? separated(nextWidth) : undefined
    lines.forEach((line, i) => {
      const { owner, edge, ink } = line
      const path = paths?.[i] ?? data[i].points
      if (line.path !== path) {
        edge.setPath(path)
        ink.setPath(path)
        line.path = path
      }
      const selected = active === owner
      const muted = active >= 0 && !selected
      if (width === nextWidth && selected === line.selected && muted === line.muted) return
      const next = style(nextWidth, selected, muted)
      edge.setOptions(next.edge)
      ink.setOptions(next.ink)
      line.selected = selected
      line.muted = muted
    })
    width = nextWidth
  }
  return { overlays: lines.flatMap(({ edge, ink }) => [edge, ink]), paint, projectedPaths }
}
