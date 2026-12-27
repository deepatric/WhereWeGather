import type { Point } from '../types'

export interface FitOptions {
  /** Unscaled CSS pixels of the whole map container, including floating cards. */
  width: number
  height: number
  /** Space occupied by UI on each edge, relative to the container. */
  left?: number
  right?: number
  top?: number
  bottom?: number
  /** Additional clearance on each side of every anchor, in CSS pixels. */
  labelX?: number
  labelY?: number
  mobile?: boolean
  integerZoom?: boolean
  minZoom?: number
  maxZoom?: number
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const rad = Math.PI / 180
const limit = Math.atan(Math.sinh(Math.PI)) / rad
const northing = (lat: number) => Math.asinh(Math.tan(clamp(lat, -limit, limit) * rad)) / (2 * Math.PI)

function axis(size: number, start: number, end: number, label: number) {
  const before = Math.max(0, start)
  const after = Math.max(0, end)
  const room = Math.max(1, size - before - after)
  // On a very small screen the label layout can put a label on the opposite
  // side of its anchor. Never assume more room than is actually uncovered.
  const margin = clamp(label, 0, room * 0.38)
  return {
    span: Math.max(1, room - 2 * margin),
    offset: clamp((before - after) / 2, -size / 2, size / 2),
  }
}

/** A north-up, 256 px Web Mercator camera for the uncovered map rectangle. */
export function fitMap(points: readonly Point[], options: FitOptions): { center: Point; zoom: number } {
  const { width, height, mobile = width <= 960, integerZoom = false } = options
  const min = options.minZoom ?? 3
  const max = Math.max(min, options.maxZoom ?? 15)
  const low = integerZoom ? Math.ceil(min) : min
  const high = integerZoom ? Math.max(low, Math.floor(max)) : max
  let west = Infinity,
    east = -Infinity,
    south = Infinity,
    north = -Infinity
  for (const [lng, lat] of points) {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue
    west = Math.min(west, lng)
    east = Math.max(east, lng)
    south = Math.min(south, lat)
    north = Math.max(north, lat)
  }
  if (west === Infinity) return { center: [0, 0], zoom: low }

  // Origin and meeting labels are up to 173 px wide (137 px on small screens).
  const x = axis(
    width,
    options.left ?? 0,
    options.right ?? 0,
    options.labelX ?? (mobile || width <= 1180 ? 76 : 94),
  )
  const y = axis(
    height,
    options.top ?? (mobile ? 52 : 74),
    options.bottom ?? (mobile ? 82 : 118),
    options.labelY ?? (mobile ? 26 : 36),
  )
  const top = northing(north)
  const bottom = northing(south)
  const worldWidth = x.span / ((east - west) / 360)
  const worldHeight = y.span / (top - bottom)
  const ideal = Math.log2(Math.min(worldWidth, worldHeight) / 256)
  // Round towards a wider view. Rounding to nearest can hide an entire marker
  // when the renderer accepts only integer zooms. Coincident points use high.
  const precision = integerZoom ? 1 : 100
  const zoom = clamp(Math.floor(ideal * precision + 1e-9) / precision, low, high)
  const world = 256 * 2 ** zoom
  // Apply asymmetric padding *after* quantization, at the actual display scale.
  const lng = (west + east) / 2 - (x.offset * 360) / world
  const latitude = Math.atan(Math.sinh(Math.PI * (top + bottom + (2 * y.offset) / world))) / rad
  return { center: [clamp(lng, -180, 180), clamp(latitude, -limit, limit)], zoom }
}
