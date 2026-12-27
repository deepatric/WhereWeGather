import { distanceMeters } from '../engine/metrics'
import type { Hub, Member, Mode, Point, Route } from '../types'
import { NoData, pointOf, request, service, type LocationValue } from './amapClient'

type Path = LocationValue[] | string
interface Leg {
  path?: Path
  polyline?: Path
  transit_mode?: string
  transit?: {
    path?: Path
    lines?: { name?: string }[]
  }
}
interface Trip {
  time?: number | string
  duration?: number | string
  distance?: number | string
  path?: Path
  steps?: Leg[]
  rides?: Leg[]
  segments?: Leg[]
}

function pathPoints(path?: Path): Point[] {
  const values = typeof path === 'string' ? path.split(';') : (path ?? [])
  return values.map(pointOf).filter((point): point is Point => Boolean(point))
}

// Transfer returns plans and per-leg alternatives. Count boardings, not alternative
// lines on a single leg. Other services return routes with steps or cycling rides.
function normalize(trip?: Trip): Route {
  if (!trip) throw new NoData('未找到可达路线')
  const seconds = Number(trip.time ?? trip.duration)
  const distance = Number(trip.distance)
  if (!Number.isFinite(seconds) || !Number.isFinite(distance) || seconds <= 0 || distance <= 0)
    throw new NoData('缺少有效路线耗时或距离')
  const legs = trip.segments ?? trip.steps ?? trip.rides ?? []
  let path = pathPoints(trip.path)
  if (!path.length) path = legs.flatMap((leg) => pathPoints(leg.transit?.path ?? leg.path ?? leg.polyline))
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
    path: path.length > 1 ? path : undefined,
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
  if (!meters) return { distance: 0, minutes: 0, transfers: 0, path: [start, end] }
  try {
    return await plan(mode, start, end, city)
  } catch (error) {
    // A short hop can have no public transport itinerary at all.
    if (mode === 'transit' && meters <= 800 && error instanceof NoData) {
      const walk = await plan('walking', start, end, city)
      return { ...walk, lines: ['全程步行'] }
    }
    if (error instanceof Error && /QPS|TOO_FREQUENT|USER_VISIT_TOO_FAST/.test(error.message)) {
      await wait(1100)
      return plan(mode, start, end, city)
    }
    throw error
  }
}

export function getRoutes(members: Member[], hub: Hub, city: string): Promise<Route[]> {
  return Promise.all(members.map((m) => route(m.mode, m.origin.point, hub.point, city)))
}
