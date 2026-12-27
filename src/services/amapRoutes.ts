import { distanceMeters } from '../engine/metrics'
import type { Hub, Member, Mode, Point, Route } from '../types'
import { NoData, pointOf, request, service, type LocationValue } from './amapClient'

type Path = LocationValue[] | string
interface Shape {
  path?: Path
  polyline?: Path
}
interface Leg extends Shape {
  transit_mode?: string
  transit?: Shape & {
    steps?: Shape[]
    lines?: (Shape & { name?: string })[]
  }
}
interface Trip extends Shape {
  time?: number | string
  duration?: number | string
  distance?: number | string
  steps?: Leg[]
  rides?: Leg[]
  segments?: Leg[]
}

function same(a: Point, b: Point) {
  return a[0] === b[0] && a[1] === b[1]
}

// Bad coordinates split a trace. Dropping the bad points and flattening the
// remainder could otherwise draw a fictitious link across the city.
function splitTrace(path?: Path): Point[][] {
  const values = typeof path === 'string' ? path.split(';') : Array.isArray(path) ? path : []
  const parts: Point[][] = []
  let part: Point[] = []
  for (const value of values) {
    const point = pointOf(value)
    if (!point) {
      if (part.length > 1) parts.push(part)
      part = []
    } else if (!part.length || !same(part[part.length - 1], point)) {
      part.push(point)
    }
  }
  if (part.length > 1) parts.push(part)
  return parts
}

function traces(shape?: Shape) {
  const paths = splitTrace(shape?.path)
  return paths.length ? paths : splitTrace(shape?.polyline)
}

// Only join repeated boundary vertices. Never connect near-but-different
// endpoints, including gaps between station gates and platforms.
function continuous(parts: Point[][]): Point[][] {
  const merged: Point[][] = []
  for (const part of parts) {
    const previous = merged[merged.length - 1]
    if (previous && same(previous[previous.length - 1], part[0])) {
      for (let i = 1; i < part.length; i++) previous.push(part[i])
    } else merged.push([...part])
  }
  return merged
}

function transitTraces(segment: Leg) {
  const detail = segment.transit
  const paths = traces(detail)
  if (paths.length) return paths
  const steps = continuous((detail?.steps ?? []).flatMap(traces))
  if (steps.length) return steps
  const supplied = traces(segment)
  return supplied.length ? supplied : traces(detail?.lines?.[0])
}

// JS API 2.0 uses plans[].segments[].transit.path for Transfer, steps[].path
// for Driving and Walking, and rides[].path for Riding. Render each transit
// segment independently. Keep path only when it can be represented losslessly.
function geometry(trip: Trip): Pick<Route, 'path' | 'paths'> {
  let paths = (trip.segments ?? []).flatMap(transitTraces)
  if (!paths.length) {
    const steps = trip.rides?.length ? trip.rides : trip.steps
    paths = continuous((steps ?? []).flatMap(traces))
  }
  if (!paths.length) paths = traces(trip)
  if (!paths.length) return {}
  const joined = paths.length === 1 ? paths : continuous(paths)
  return joined.length === 1 ? { paths, path: joined[0] } : { paths }
}

// Transfer returns plans and per-leg alternatives. Count boardings, not alternative
// lines on a single leg. Other services return routes with steps or cycling rides.
function normalize(trip?: Trip): Route {
  if (!trip) throw new NoData('未找到可达路线')
  const seconds = Number(trip.time ?? trip.duration)
  const distance = Number(trip.distance)
  if (!Number.isFinite(seconds) || !Number.isFinite(distance) || seconds <= 0 || distance <= 0)
    throw new NoData('缺少有效路线耗时或距离')
  const boarded = (trip.segments ?? []).filter(
    (leg) => leg.transit_mode !== 'WALK' && (leg.transit_mode || leg.transit?.lines?.length),
  )
  const lines = boarded
    .map((leg) => leg.transit?.lines?.[0]?.name?.split(/[（(]/)[0])
    .filter((line): line is string => Boolean(line))
  return {
    minutes: Math.ceil(seconds / 60),
    distance: Math.round(distance),
    transfers: Math.max(0, boarded.length - 1),
    lines,
    ...geometry(trip),
  }
}

const routeServices = { transit: 'Transfer', driving: 'Driving', walking: 'Walking', riding: 'Riding' }
const readyAt = new Map<Mode, number>()
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Stagger calls per plugin across simultaneous candidate and merchant searches.
async function plan(mode: Mode, start: Point, end: Point, city: string) {
  const plugin = await service(
    routeServices[mode],
    mode === 'transit' ? { city, policy: 0, extensions: 'all' } : { extensions: 'all' },
  )
  const slot = Math.max(Date.now(), readyAt.get(mode) ?? 0)
  readyAt.set(mode, slot + 230)
  if (slot > Date.now()) await wait(slot - Date.now())
  const result = await request<{ plans?: Trip[]; routes?: Trip[] }>('路线规划', (done) =>
    plugin.search(start, end, done),
  )
  return normalize(result.plans?.[0] ?? result.routes?.[0])
}

export async function route(mode: Mode, start: Point, end: Point, city: string): Promise<Route> {
  const meters = distanceMeters(start, end)
  if (!meters) return { distance: 0, minutes: 0, transfers: 0 }
  try {
    return await plan(mode, start, end, city)
  } catch (error) {
    // A short hop can have no public transport itinerary at all.
    if (mode === 'transit' && meters <= 800 && error instanceof NoData) {
      const walk = await plan('walking', start, end, city)
      return { ...walk, lines: ['全程步行'] }
    }
    if (
      error instanceof Error &&
      /QPS|TOO_FREQUENT|USER_VISIT_TOO_FAST|网络与服务配额|路线规划超时/.test(error.message)
    ) {
      await wait(1100)
      return plan(mode, start, end, city)
    }
    throw error
  }
}

export function getRoutes(members: Member[], hub: Hub, city: string): Promise<Route[]> {
  return Promise.all(members.map((m) => route(m.mode, m.origin.point, hub.point, city)))
}
