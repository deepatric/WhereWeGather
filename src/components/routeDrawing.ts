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

// Map and overlay use the same 2D Web Mercator scale. Offset *only* the
// display copies of shared segments. Raw AMap geometry, timing and navigation
// endpoints stay untouched, and single-route inspection uses exact geometry.
export function displayedPaths(data: Trace[], zoom: number, gap: number) {
  const radius = (256 * 2 ** zoom) / (2 * Math.PI)
  const rad = Math.PI / 180
  const project = ([x, y]: Point): Point => [radius * x * rad, -radius * Math.asinh(Math.tan(y * rad))]
  const inverse = ([x, y]: Point): Point => [x / radius / rad, Math.atan(Math.sinh(-y / radius)) / rad]
  const projected = data.map(({ owner, points }) => ({ owner, points: points.map(project) }))
  return separateRoutes(projected, gap).map((segment, i) =>
    segment.map((q, j) => {
      if (j === 0) return data[i].points[0]
      if (j === segment.length - 1) return data[i].points[data[i].points.length - 1]
      return inverse(q)
    }),
  )
}

export function routeDrawing(
  A: any,
  map: any,
  data: Trace[],
  members: Member[],
  toggle: (owner: number) => void,
) {
  const lines = data.map(({ owner, points }) => {
    const common = { path: points, lineJoin: 'round', lineCap: 'round', showDir: false, bubble: true }
    const edge = new A.Polyline({ ...common, strokeColor: '#fff', strokeWeight: 8, zIndex: 40 })
    const ink = new A.Polyline({
      ...common,
      strokeColor: routeInk(members[owner].color),
      strokeWeight: 4.5,
      zIndex: 50,
      cursor: 'pointer',
    })
    ink.on?.('click', () => toggle(owner))
    return { owner, edge, ink }
  })
  let scale = '',
    previous: number | undefined
  let paths: Point[][] = []
  function paint(active: number) {
    if (!lines.length) return
    const zoom = map.getZoom?.() ?? 12
    const compact = window.innerWidth <= 960
    const width = compact ? 3.6 : 4.6
    const key = zoom.toFixed(2) + '-' + compact
    if (key === scale && active === previous) return
    if (key !== scale) {
      paths = displayedPaths(data, zoom, width + 1.6)
      scale = key
    }
    previous = active
    lines.forEach(({ owner, edge, ink }, i) => {
      const selected = active === owner
      const muted = active >= 0 && !selected
      const path = active < 0 ? paths[i] : data[i].points
      const strokeWeight = muted ? width * 0.8 : selected ? width + 1.3 : width
      edge.setPath(path)
      ink.setPath(path)
      // All casings below all strokes: a later casing never erases its neighbour.
      edge.setOptions({
        strokeWeight: strokeWeight + 3.2,
        strokeOpacity: muted ? 0.34 : 1,
        zIndex: selected ? 70 : 40,
      })
      ink.setOptions({ strokeWeight, strokeOpacity: muted ? 0.18 : 1, zIndex: selected ? 71 : 50 })
    })
  }
  return { overlays: lines.flatMap(({ edge, ink }) => [edge, ink]), paint }
}
