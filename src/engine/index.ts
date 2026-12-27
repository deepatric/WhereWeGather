import { demoHubs, metro, stations } from '../data/demo'
import metroPaths from '../data/metroPaths.json'
import { visitIdea } from '../report/story'
import type { Candidate, Hub, Member, Plan, Point, Preference, Route, Scene, Venue } from '../types'
import { centroid, distanceMeters, evaluate } from './metrics'

export { centroid, distanceMeters, evaluate, rankVenues } from './metrics'

// 每条线路上的每个车站独立建点，同名站之间的边单独计换乘耗时。
const nodes = metro.flatMap((line, i) =>
  line.map((name, j) => ({
    name,
    line: i + 1,
    stop: j,
    point: stations[name],
  })),
)
const graph = nodes.map((a) =>
  nodes.flatMap((b, index) => {
    if (a.line !== b.line && a.name === b.name) {
      return [{ index, minutes: a.name === '大行宫' ? 6 : 5 }]
    }
    if (a.line !== b.line || Math.abs(a.stop - b.stop) !== 1) return []
    return [{ index, minutes: 1.1 + distanceMeters(a.point, b.point) / 1150 }]
  }),
)

// OSM 上、下行轨道各自保留。只在两个相邻区段共用同一个停靠点时拼接。
// 不补出发地接驳、换乘通道或数据缺口。来源与底图对齐方式见 docs/map.md。
const rails: Record<string, number[][]> = metroPaths.segments
function railGeometry(stops: typeof nodes) {
  const paths: Point[][] = []
  let current: Point[] | undefined
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1],
      b = stops[i]
    const segment = a.line === b.line ? rails[`${a.line}:${a.name}>${b.name}`] : undefined
    if (!segment || segment.length < 3) {
      current = undefined
      continue
    }
    const last = current?.at(-1)
    if (!current || !last || last[0] !== segment[0][0] || last[1] !== segment[0][1]) {
      current = []
      paths.push(current)
    }
    for (let j = current.length ? 1 : 0; j < segment.length; j++) {
      const [x, y] = segment[j]
      current.push([x, y])
    }
  }
  return paths.length ? paths : undefined
}

// 多起点 Dijkstra。起点是最近车站的各条可选线路，终点也允许多线。
function byMetro(start: Point, hub: Hub): Route {
  const distances = nodes.map((node) => distanceMeters(start, node.point))
  const approach = Math.min(...distances)
  const times = distances.map((d) => (d === approach ? 0 : Infinity))
  const previous = nodes.map(() => -1)
  const visited = new Set<number>()
  for (;;) {
    let u = -1
    for (let i = 0; i < nodes.length; i++) {
      if (!visited.has(i) && times[i] < (u < 0 ? Infinity : times[u])) u = i
    }
    if (u === -1) throw new Error('未能连接到演示轨道网')
    if (nodes[u].name === hub.name) {
      const stops = []
      for (let i = u; i >= 0; i = previous[i]) stops.unshift(nodes[i])
      const lines: string[] = []
      let distance = approach
      for (const [index, stop] of stops.entries()) {
        const line = stop.line + '号线'
        if (lines.at(-1) !== line) lines.push(line)
        if (index > 0) distance += distanceMeters(stops[index - 1].point, stop.point)
      }
      // 周末沙盘的接驳、进出站及候车开销。最近站就是终点时只计步行。
      const access: Record<string, number> = { 仙林中心: 8, 鼓楼: 13, 元通: 10, 夫子庙: 8 }
      const extra = times[u] ? (access[stops[0].name] ?? 8) : 0
      const feeder = approach > 1000
      if (!times[u]) lines.length = 0
      if (feeder) {
        lines.unshift('接驳公交')
        distance += Math.round(approach * 0.25)
      }
      const minutes = Math.round(times[u] + extra + (feeder ? 6 + (approach * 1.25) / 300 : approach / 75))
      return {
        minutes,
        transfers: Math.max(0, lines.length - 1),
        distance,
        paths: railGeometry(stops),
        lines,
      }
    }
    visited.add(u)
    for (const { index, minutes } of graph[u]) {
      if (times[u] + minutes < times[index]) {
        times[index] = times[u] + minutes
        previous[index] = u
      }
    }
  }
}

function route(member: Member, hub: Hub): Route {
  const start = member.origin.point
  const direct = distanceMeters(start, hub.point)
  if (member.mode === 'transit' && direct > 800) return byMetro(start, hub)
  // 其他出行方式用城市道路绕行系数与平均速度估算，短途公交改步行。
  const [factor, metersPerMinute, overhead] =
    member.mode === 'driving' ? [1.32, 430, 6] : member.mode === 'riding' ? [1.2, 240, 2] : [1.16, 78, 0]
  const distance = Math.round(direct * factor)
  const minutes = distance ? Math.ceil(distance / metersPerMinute) + overhead : 0
  return {
    minutes,
    transfers: 0,
    distance,
    lines: member.mode === 'transit' && distance ? ['全程步行'] : [],
  }
}

export function demoPlan(members: Member[], scene: Scene, preference: Preference): Plan {
  if (members.length < 2 || members.length > 6) throw new Error('请添加 2 至 6 位成员')
  const center = centroid(members.map((m) => m.origin.point))
  const near = (hub: Hub) => distanceMeters(center, hub.point)
  const candidates = [...demoHubs]
    .sort((a, b) => near(a) - near(b))
    .slice(0, 4)
    .map((hub) =>
      evaluate(
        hub,
        members.map((m) => route(m, hub)),
        preference,
      ),
    )
    .sort((a, b) => a.cost - b.cost)
  return { members, scene, preference, candidates, live: false, city: '南京' }
}

export function explain(c: Candidate, members: Member[], venues: Venue[], scene: Scene): string[] {
  const far = members[c.routes.findIndex((r) => r.minutes === c.max)]
  const near = members[c.routes.findIndex((r) => r.minutes === c.min)]
  const spread = c.max - c.min
  const transfers = Math.max(...c.routes.map((r) => r.transfers))
  const venue = venues[0]
  const meetup = `咱们 ${members.length} 个人在${c.name}碰头`
  const travel = c.max === 0 ? '大家的出发地都在集合点' : `路上平均约 ${Math.round(c.mean)} 分钟`
  const transit = transfers ? `，最多换乘 ${transfers} 次` : ''
  const timing =
    spread >= 10 && far && near && far.name !== near.name
      ? `${far.name}可以比${near.name}早 ${spread} 分钟出发`
      : spread > 0
        ? `大家用时最多差 ${spread} 分钟`
        : '大家路上花的时间一样'
  const walk = !venue
    ? '先到的拍张周围的照片发群里认路'
    : venue.distance === 0
      ? '聚会场地就在集合点'
      : `人齐后一块儿步行约 ${Math.round(venue.distance)} 米`
  const next = venue ? `到了「${venue.name}」，` : '附近还没找到合适的场地，'
  return [
    `${meetup}，${travel}${transit}。`,
    `${timing}，${walk}。`,
    `${next}${visitIdea(scene, members.length, venue)}。`,
  ]
}
