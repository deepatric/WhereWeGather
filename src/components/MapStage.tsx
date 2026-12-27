import {
  Component,
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react'
import {
  LocateFixed,
  Plus,
  Minus,
  Route,
  Orbit,
  Layers,
  X,
  Crosshair,
  Maximize,
  Minimize,
  Footprints,
  ChevronRight,
  Map as RoadMap,
} from 'lucide-react'
import { BaseMap } from './BaseMap'
import { RasterPalette } from './RasterPalette'
import { fitMap } from '../engine/mapFit'
import { Face, faceAsset } from './Avatar'
import { modes } from '../constants'
import { routeDrawing, routeInk, traces, type Trace } from './routeDrawing'
import { separateRoutes } from '../engine/lanes'
import type { Candidate, Member, Plan, Point, Venue } from '../types'
import { demoReach, walkingReach } from '../engine/reach'
import { route } from '../services/amapRoutes'
import { preset } from '../data/demo'

type View = { center: Point; scale: number }
interface Props {
  plan: Plan
  members: Member[]
  selected: number
  sdk: any
  pick?: Member
  cancel: () => void
  onPoint: (pt: Point) => void
  onDetails: () => void
  full: boolean
  expand: () => void
  iteration: number
  city: string
  venues: Venue[]
  onVenue: (v: Venue) => void
  onFailure: () => void
}

const bound = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
function project(pt: Point, v: View, w: number, h: number): Point {
  return [w / 2 + (pt[0] - v.center[0]) * v.scale, h / 2 - ((pt[1] - v.center[1]) * v.scale) / 0.848]
}
function unproject(x: number, y: number, v: View, w: number, h: number): Point {
  return [v.center[0] + (x - w / 2) / v.scale, v.center[1] - ((y - h / 2) * 0.848) / v.scale]
}

function GeoLabels({
  coords,
  center,
  c,
  people,
  draft,
  active,
  onDetails,
  toggle,
  full,
  roads,
}: {
  coords: Point[]
  center: Point
  c: Candidate
  people: Member[]
  draft: boolean
  active: number
  onDetails: () => void
  toggle: (i: number) => void
  full: boolean
  roads: Point[]
}) {
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!host.current) return
    const labels = Array.from(host.current.querySelectorAll<HTMLElement>('.liveDot'), (dot, i) => ({
      dot,
      line: dot.querySelector('i')!,
      label: dot.querySelector('button')!,
      owner: draft ? i : i - 1,
    }))
    const frame = host.current.getBoundingClientRect()
    arrangeLabels(
      host.current,
      labels,
      full,
      roads.map(([x, y]) => [x + frame.left, y + frame.top]),
    )
  }, [coords, center, full, roads, draft])
  return (
    <div ref={host} className="geoLabels absolute inset-0">
      {!draft && (
        <div
          className="liveDot meetingDot"
          style={{ left: center[0], top: center[1], '--dot-color': '#6943f8' } as React.CSSProperties}
        >
          <i />
          <button className="livePin" onClick={onDetails} title="查看通勤明细">
            <span>集合</span>
            <b>{c.name}</b>
          </button>
        </div>
      )}
      {people.map((m, i) => (
        <div
          key={m.id}
          className={'liveDot ' + (active >= 0 && active !== i ? 'mutedRoute' : '')}
          style={
            { left: coords[i][0], top: coords[i][1], '--dot-color': routeInk(m.color) } as React.CSSProperties
          }
        >
          <i />
          <button
            className="liveOrigin originPoint"
            aria-pressed={active === i}
            onClick={draft ? undefined : () => toggle(i)}
            title={m.name + ' · ' + m.origin.name}
          >
            <span>
              <Face emoji={m.emoji} />
            </span>
            <div>
              <b>{m.origin.name}</b>
              <small>
                {draft
                  ? m.name
                  : (c.routes[i].lines?.[0] === '全程步行' ? '步行' : modes[m.mode].name) +
                    ' · ' +
                    c.routes[i].minutes +
                    ' 分钟'}
              </small>
            </div>
          </button>
        </div>
      ))}
    </div>
  )
}

function HubPin({ c, onDetails }: { c: Candidate; onDetails: () => void }) {
  return (
    <button onClick={onDetails} className="pin" title="查看通勤明细">
      <i className="radar" />
      <i className="ripples" />
      <i className="ripples delayed" />
      <svg className="pinArt" viewBox="0 0 88 100" fill="none">
        <defs>
          <linearGradient id="gloss" x1=".15" y1="0" x2=".8" y2="1">
            <stop stopColor="#a381ff" />
            <stop offset=".44" stopColor="#7346FC" />
            <stop offset="1" stopColor="#4922DA" />
          </linearGradient>
        </defs>
        <path
          d="M44 96C39 96 6 65 6 41A38 38 0 1 1 82 41C82 65 49 96 44 96Z"
          fill="url(#gloss)"
          stroke="#fff"
          strokeWidth="4"
        />
        <path d="M15 40Q17 18 38 13" stroke="#fff" opacity=".32" strokeWidth="4" strokeLinecap="round" />
        <path d="M32 32v7m23-7v7M30 51q14 16 28 0" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
      </svg>
      <strong>{c.name}</strong>
    </button>
  )
}

function diagramPath(start: Point, end: Point) {
  const [x, y] = start,
    dx = end[0] - x,
    dy = end[1] - y
  const control = 0.23 * (dx * dy < 0 ? -1 : 1)
  return 'M' + start + ' Q' + (x + dx * 0.5 - dy * control) + ' ' + (y + dy * 0.5 + dx * control) + ' ' + end
}
function Bubble({ member: m, minutes }: { member: Member; minutes: number }) {
  return (
    <span className="bubble" style={{ '--who': m.color } as React.CSSProperties}>
      <span className="marker">
        <Face emoji={m.emoji} />
      </span>
      <span className="mapTag">
        <b>{m.origin.name}</b>
        <em />
        {minutes} 分钟
      </span>
    </span>
  )
}
class MapGuard extends Component<{ children: ReactNode; onFailure: () => void }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch() {
    this.props.onFailure()
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}
type LiveLabel = { dot: HTMLElement; line: HTMLElement; label: HTMLElement; owner: number }

// Keep the geographic anchor fixed. Offset only its label and connect it back
// to the dot even if several people start at the very same place.
function arrangeLabels(host: HTMLElement, labels: LiveLabel[], full: boolean, routes: Point[]) {
  const mobile = innerWidth <= 960
  const frame = host.getBoundingClientRect()
  const left =
    mobile || full
      ? frame.left
      : (document.querySelector('.leftRail')?.getBoundingClientRect().right ?? frame.left)
  const right = frame.right - (left - frame.left)
  const gap = !mobile && right - left < 440 ? 4 : 6
  const used: DOMRect[] = []
  for (const item of host.querySelectorAll('.venueDot')) used.push(item.getBoundingClientRect())
  host
    .closest('.mapStage')
    ?.querySelectorAll('.tools, .mapNote')
    .forEach((item) => {
      used.push(item.getBoundingClientRect())
    })
  const dots = labels.map(({ dot }) => dot.getBoundingClientRect())
  // Batch DOM reads before changes to label positions. Changing a leader's
  // width invalidates layout, so never measure the next label inside that loop.
  const sizes = labels.map(({ label }) => [label.offsetWidth, label.offsetHeight])
  const top = frame.top + (mobile ? 52 : 74)
  const bottom = frame.bottom - (mobile ? 82 : 118)
  let outside = 0
  let hubOutside = false
  const hub = dots[labels.findIndex(({ owner }) => owner === -1)]
  labels.forEach(({ label, line, owner, dot: marker }, i) => {
    const dot = dots[i]
    const x = dot.left + dot.width / 2,
      y = dot.top + dot.height / 2
    const [w, h] = sizes[i]
    const clipped = x < left + 7 || x > right - 7 || y < frame.top + 9 || y > frame.bottom - 9
    marker.style.visibility = clipped ? 'hidden' : ''
    if (clipped) {
      if (owner >= 0) outside++
      else hubOutside = true
      return
    }
    if (!w) return
    // Prefer labels on the same side of the hub as their origin. Otherwise
    // two nearby origins can get visually swapped by crossing leader lines.
    const outwardX = hub ? x - (hub.left + hub.width / 2) : 0
    const outwardY = hub ? y - (hub.top + hub.height / 2) : 0
    const distance = Math.max(1, Math.hypot(outwardX, outwardY))
    let best = Infinity,
      choice = new DOMRect()
    for (const radius of [h / 2 + 15, 54, 78, 106, 142, 174]) {
      for (let step = 0; step < 16; step++) {
        const angle = (step * Math.PI) / 8
        const a = bound(x + Math.sin(angle) * radius, left + gap + w / 2, right - gap - w / 2)
        const b = bound(y - Math.cos(angle) * radius, top + h / 2, bottom - h / 2)
        const rect = new DOMRect(a - w / 2, b - h / 2, w, h)
        const overlaps = (other: DOMRect) =>
          rect.left < other.right + gap &&
          rect.right > other.left - gap &&
          rect.top < other.bottom + gap &&
          rect.bottom > other.top - gap
        if (used.some(overlaps) && best < 1000) continue
        if (dots.some(overlaps) && best < 250) continue
        let crossings = 0
        for (const [px, py] of routes) {
          if (px > rect.left - 3 && px < rect.right + 3 && py > rect.top - 3 && py < rect.bottom + 3)
            crossings++
          if (crossings === 8) break
        }
        const length = Math.hypot(a - x, b - y)
        const direction = ((a - x) * outwardX + (b - y) * outwardY) / (distance * Math.max(1, length))
        // Keep long leaders from disappearing behind a previously placed card.
        const hidden = used.some((box) => {
          for (let t = 0.2; t < 1; t += 0.2) {
            const px = x + (a - x) * t
            const py = y + (b - y) * t
            if (px > box.left && px < box.right && py > box.top && py < box.bottom) return true
          }
          return false
        })
        const score =
          length +
          Math.max(0, -direction) * 110 -
          direction * 7 +
          crossings * 9 +
          (hidden ? 100 : 0) +
          used.filter(overlaps).length * 1000 +
          dots.filter(overlaps).length * 250 +
          step * 0.2
        if (score < best) {
          choice = rect
          best = score
        }
      }
    }
    used.push(choice)
    const dx = choice.left + w / 2 - x,
      dy = choice.top + h / 2 - y
    label.style.transform =
      'translate(-50%,-50%) translate(' + Math.round(dx) + 'px,' + Math.round(dy) + 'px)'
    line.style.width = Math.hypot(dx, dy) + 'px'
    line.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)'
  })
  return outside ? outside + ' 位成员在视野外' : hubOutside ? '集合点在视野外' : ''
}

function LiveMap({
  p,
  c,
  register,
  reach,
  walking,
  active,
  toggle,
  streets,
}: {
  p: Props
  c: Candidate
  register: (v: any) => void
  reach: Point[]
  walking: boolean
  active: number
  toggle: (owner: number) => void
  streets: boolean
}) {
  const [offMap, setOffMap] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const mapRef = useRef<any>()
  const isRaster = () => !!ref.current?.querySelector('.amap-layer-tile')
  const A = p.sdk
  const actions = useRef(p)
  const paint = useRef<(active: number) => void>()
  const selectedRoute = useRef(active)
  const focus = useRef(toggle)
  focus.current = toggle
  selectedRoute.current = active
  actions.current = p
  useEffect(() => {
    const map = new A.Map(ref.current, {
      viewMode: '2D',
      zoom: 12,
      center: c.point,
      resizeEnable: true,
      showIndoorMap: false,
      features: ['bg'],
      mapStyle: 'amap://styles/whitesmoke',
    })
    mapRef.current = map
    register(map)
    map.on('click', (e: any) => {
      if (actions.current.pick) actions.current.onPoint([e.lnglat.getLng(), e.lnglat.getLat()])
    })
    return () => {
      register(null)
      map.destroy()
    }
  }, [A, register])
  useEffect(() => {
    paint.current?.(active)
  }, [active])
  useEffect(() => {
    const map = mapRef.current
    let current = ''
    function layers() {
      const host = ref.current
      if (!host) return
      const zoom = map.getZoom?.() ?? 12
      const roads = walking || streets
      // Keep the overview quiet, restore details when locating destinations.
      const features =
        p.pick || (roads && zoom >= 15.5) ? ['bg', 'road', 'point'] : roads ? ['bg', 'road'] : ['bg']
      host.dataset.basemap = isRaster() ? 'raster' : 'vector'
      if (current === features.join()) return
      host.dataset.roads = features.includes('point') ? 'places' : roads ? 'streets' : 'quiet'
      current = features.join()
      map.setFeatures?.(features)
    }
    layers()
    map.on('complete', layers)
    map.on('zoomend', layers)
    return () => {
      map.off?.('complete', layers)
      map.off?.('zoomend', layers)
    }
  }, [A, streets, walking, p.pick])
  useEffect(() => {
    const map = mapRef.current
    const draft = p.members !== p.plan.members || !p.plan.live
    setOffMap('')
    const overlays: any[] = []
    const labels: LiveLabel[] = []
    const bounds: Point[] = draft ? [] : [c.point]
    const data: Trace[] = draft || walking ? [] : traces(c)
    const drawing = routeDrawing(A, map, data, p.members, (i) => focus.current(i))
    overlays.push(...drawing.overlays)
    for (const segment of data) for (const point of segment.points) bounds.push(point)
    function mark(position: Point, el: HTMLButtonElement, owner: number, color: string) {
      const dot = document.createElement('div')
      dot.className = 'liveDot' + (owner === -1 ? ' meetingDot' : '')
      dot.style.setProperty('--dot-color', color)
      const line = document.createElement('i')
      dot.append(line, el)
      labels.push({ dot, line, label: el, owner })
      overlays.push(
        new A.Marker({ position, anchor: 'center', content: dot, zIndex: owner === -1 ? 200 : 160 }),
      )
    }
    if (!draft) {
      const pin = document.createElement('button')
      pin.className = 'livePin'
      pin.title = c.name + ' · 通勤明细'
      const badge = document.createElement('span')
      badge.textContent = '集合'
      const title = document.createElement('b')
      title.textContent = c.name.replace(/(?:·[^·(（]+)?[（(]地铁站[)）]$/, '')
      pin.append(badge, title)
      pin.onclick = () => actions.current.onDetails()
      mark(c.point, pin, -1, '#6a43f4')
    }
    if (walking && !draft) {
      if (!reach.length)
        overlays.push(
          new A.Circle({
            center: c.point,
            radius: 800,
            strokeColor: '#7243FC',
            strokeWeight: 1.6,
            fillColor: '#794BFF',
            fillOpacity: 0.09,
            strokeStyle: 'dashed',
            bubble: true,
          }),
        )
      else
        overlays.push(
          new A.Polygon({
            path: reach,
            strokeColor: '#6b42fe',
            strokeWeight: 2,
            fillColor: '#6943f8',
            fillOpacity: 0.12,
            bubble: true,
          }),
        )
      p.venues.forEach((v, i) => {
        const el = document.createElement('button')
        el.className = 'venueDot'
        el.title = v.name
        el.textContent = String(i + 1)
        el.onclick = () => p.onVenue(v)
        overlays.push(new A.Marker({ position: v.point, anchor: 'center', content: el, zIndex: 210 }))
      })
    } else
      p.members.forEach((m, i) => {
        if (!m.origin.point[0]) return
        bounds.push(m.origin.point)
        const r = draft ? undefined : c.routes[i]
        const el = document.createElement('button')
        el.className = 'liveOrigin'
        const who = document.createElement('span')
        const asset = faceAsset(m.emoji)
        if (asset) {
          const img = document.createElement('img')
          img.alt = m.emoji
          img.src = asset
          img.draggable = false
          who.append(img)
        } else who.textContent = m.emoji
        const copy = document.createElement('div')
        const label = document.createElement('b')
        label.textContent = m.origin.name
        copy.append(label)
        const meta = document.createElement('small')
        meta.textContent = r
          ? (r.lines?.[0] === '全程步行' ? '步行' : modes[m.mode].name) + ' · ' + r.minutes + ' 分钟'
          : m.name
        copy.append(meta)
        el.append(who, copy)
        el.title = m.name + ' · ' + m.origin.name + (r ? ' · 点击突出路线' : '')
        el.setAttribute('aria-label', el.title)
        if (!draft) el.onclick = () => focus.current(i)
        mark(m.origin.point, el, i, routeInk(m.color))
      })
    const highlight = (i: number) => {
      drawing.paint(i)
      for (const { label, dot, owner } of labels) {
        if (owner < 0 || draft) continue
        label.setAttribute('aria-pressed', String(owner === i))
        dot.classList.toggle('mutedRoute', i >= 0 && i !== owner)
      }
    }
    if (!overlays.length) {
      map.setCity(p.city)
      map.wwgFit = () => map.setCity(p.city)
      return
    }
    map.add(overlays)
    paint.current = highlight
    highlight(selectedRoute.current)
    let integerFit = false
    const resize = () => {
      const box = ref.current
      if (!box?.clientWidth) return
      const mobile = window.innerWidth <= 960
      const w = box.clientWidth,
        h = box.clientHeight
      const rail = document.querySelector('.leftRail')?.getBoundingClientRect().right || 0
      const side = actions.current.full || actions.current.pick || mobile ? 0 : rail
      if (walking) {
        // The initial radius is replaced by a sampled polygon a moment later.
        // Fit both without flying twice through the numbered venue markers.
        map.setFitView(overlays, true, [84, side + 36, 110, side + 36], 16)
        queuePlacement()
        return
      }
      // Raster tiles snap to whole zooms. Rounding up pushes the outermost
      // member under a panel, especially on high-DPI displays.
      integerFit = isRaster()
      const { zoom, center } = fitMap(bounds, {
        width: w,
        height: h,
        left: side,
        right: side,
        mobile,
        integerZoom: integerFit,
      })
      map.wwgDefaultZoom = zoom
      map.setZoomAndCenter(zoom, center, integerFit, draft ? 240 : 540)
    }
    const timer = window.setTimeout(resize, 30)
    const place = () => {
      const host = ref.current
      if (!host?.isConnected) return
      if (!walking && !integerFit && isRaster()) resize()
      highlight(selectedRoute.current)
      const rect = host.getBoundingClientRect()
      const pathSamples: Point[] = []
      // In a north-up 2D map a single SDK projection anchors all cached
      // Mercator coordinates. Limit label scoring to the current viewport.
      const anchor = data.length && map.lngLatToContainer?.(c.point)
      if (anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) {
        const scale = (256 * 2 ** map.getZoom()) / (2 * Math.PI)
        const ox = anchor.x + rect.left - ((c.point[0] * Math.PI) / 180) * scale
        const oy = anchor.y + rect.top + Math.asinh(Math.tan((c.point[1] * Math.PI) / 180)) * scale
        outer: for (const path of drawing.projectedPaths()) {
          let prev: Point | undefined
          for (const [u, v] of path) {
            const x = ox + u * scale,
              y = oy + v * scale
            const px = prev?.[0] ?? x,
              py = prev?.[1] ?? y
            if (prev && Math.abs(px - x) + Math.abs(py - y) < 6) continue
            prev = [x, y]
            if (
              Math.max(x, px) < rect.left ||
              Math.min(x, px) > rect.right ||
              Math.max(y, py) < rect.top ||
              Math.min(y, py) > rect.bottom
            )
              continue
            const count = Math.max(1, Math.min(160, Math.ceil(Math.hypot(x - px, y - py) / 8)))
            for (let k = 1; k <= count; k++) {
              const sx = px + ((x - px) * k) / count,
                sy = py + ((y - py) * k) / count
              if (sx >= rect.left && sx <= rect.right && sy >= rect.top && sy <= rect.bottom)
                pathSamples.push([sx, sy])
              if (pathSamples.length >= 1600) break outer
            }
          }
        }
      }
      delete host.dataset.moving
      const outside = arrangeLabels(
        host,
        labels,
        !!(actions.current.full || actions.current.pick),
        pathSamples,
      )
      if (!walking && !draft && !actions.current.pick) setOffMap(outside)
    }
    // AMap may emit moveend before it positions the marker DOM. Measure in
    // the next frame, merging moveend, zoomend and complete from the same fit.
    let pendingFrame = 0
    let settling = 0
    let trailing = 0
    const moving = () => {
      if (ref.current) ref.current.dataset.moving = 'true'
      window.clearTimeout(settling)
      window.clearTimeout(trailing)
      cancelAnimationFrame(pendingFrame)
      pendingFrame = 0
      settling = window.setTimeout(queuePlacement, 650)
    }
    function queuePlacement() {
      if (pendingFrame) return
      window.clearTimeout(trailing)
      trailing = window.setTimeout(() => {
        pendingFrame = requestAnimationFrame(() => {
          pendingFrame = 0
          place()
        })
      }, 48)
    }
    settling = window.setTimeout(queuePlacement, 680)
    const afterResize = () => {
      resize()
      window.clearTimeout(settling)
      settling = window.setTimeout(queuePlacement, 720)
    }
    map.on('movestart', moving)
    map.on('zoomstart', moving)
    map.on('moveend', queuePlacement)
    map.on('zoomend', queuePlacement)
    map.on('complete', queuePlacement)
    map.wwgFit = afterResize
    window.addEventListener('resize', afterResize)
    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(settling)
      window.clearTimeout(trailing)
      if (ref.current) delete ref.current.dataset.moving
      cancelAnimationFrame(pendingFrame)
      paint.current = undefined
      map.off?.('movestart', moving)
      map.off?.('zoomstart', moving)
      map.off?.('moveend', queuePlacement)
      map.off?.('zoomend', queuePlacement)
      map.off?.('complete', queuePlacement)
      window.removeEventListener('resize', afterResize)
      map.remove(overlays)
    }
  }, [
    c,
    p.plan.members,
    p.plan.live,
    p.members,
    p.full,
    p.pick,
    A,
    p.city,
    walking,
    reach,
    walking ? p.venues : null,
  ])
  const paths =
    walking || p.members !== p.plan.members || !p.plan.live ? [] : c.routes.flatMap((r) => r.paths || [])
  return (
    <>
      <div
        className="absolute inset-0"
        data-segments={paths.length}
        data-route-points={paths.reduce((sum, path) => sum + path.length, 0)}
        ref={ref}
      />
      {offMap && !walking && !p.pick && (
        <button className="mapNote offMap" onClick={() => mapRef.current?.wwgFit?.()}>
          <LocateFixed size={14} />
          {offMap} <b>看全图</b>
        </button>
      )}
    </>
  )
}

export function MapStage(p: Props) {
  const { plan, selected, pick } = p,
    c = plan.candidates[selected]
  const parent = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0, avail: 0 })
  const { w, h, avail } = size
  const [geo, setGeo] = useState(false)
  const [walkMode, setWalkMode] = useState(false)
  const draft = p.members !== plan.members || (!!p.sdk && !plan.live)
  const visible = draft ? p.members.filter((m) => m.origin.point[0] !== 0) : plan.members
  const walking = walkMode && !pick && !draft
  const [streets, showStreets] = useState(false)
  const [focused, setFocused] = useState<number>(-1)
  const active = draft || walking || pick || !visible[focused] ? -1 : focused
  const toggle = (id: number) => setFocused((current) => (id === current ? -1 : id))
  useEffect(() => {
    setFocused(-1)
  }, [c, draft, walkMode, pick, geo])
  useEffect(() => {
    if (active < 0) return
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocused(-1)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [active])
  const [reach, setReach] = useState<Point[]>([])
  const [sampling, setSampling] = useState(false)
  const [view, setView] = useState<View>({ center: c.point, scale: 4000 })
  const drag = useRef<{ x: number; y: number; v: View; moved: boolean }>()
  const frame = useRef(0)
  const api = useRef<any>()
  const register = useCallback((map: any) => {
    api.current = map
  }, [])
  const isLive = !!p.sdk
  useEffect(() => {
    if (!walking) return
    if (!isLive) {
      setSampling(false)
      setReach(demoReach(c.point))
      return
    }
    const controller = new AbortController()
    setReach([])
    setSampling(true)
    walkingReach(c.point, (end) => route('walking', c.point, end, plan.city), controller.signal).then(
      (points) => {
        if (!controller.signal.aborted) {
          setReach(points)
          setSampling(false)
        }
      },
    )
    return () => controller.abort()
  }, [walking, isLive, c, plan.city])
  useEffect(() => {
    setWalkMode(false)
  }, [plan.live, p.iteration])
  const mobile = w <= 960
  const real = geo || !!pick || draft
  const minScale = Math.max(1280, (avail + 25) / 0.585, h / 0.405)
  const clamp = (v: View): View => {
    const scale = bound(v.scale, minScale, 23000)
    const x = (avail + 16) / 2 / scale,
      y = (h * 0.424) / scale
    return {
      scale,
      center: [bound(v.center[0], 118.505 + x, 119.105 - x), bound(v.center[1], 31.858 + y, 32.208 - y)],
    }
  }
  useLayoutEffect(() => {
    let ro = new ResizeObserver(() => {
      setSize({
        w: parent.current!.clientWidth,
        h: parent.current!.clientHeight,
        avail: stage.current!.clientWidth,
      })
    })
    ro.observe(parent.current!)
    ro.observe(stage.current!)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(frame.current)
    }
  }, [])
  const fit = (): View => {
    if (walking)
      return clamp({ center: [c.point[0], c.point[1] - 0.001], scale: Math.min(avail * 44, (h - 150) * 51) })
    const points = visible.map((m) => m.origin.point)
    if (!draft || !points.length) points.push(c.point)
    const x = points.map((v) => v[0]),
      y = points.map((v) => v[1])
    const lng = (Math.max(...x) + Math.min(...x)) / 2,
      lat = (Math.max(...y) + Math.min(...y)) / 2
    const free = mobile ? h - 94 : h - 148
    const scale = real
      ? Math.min(
          (avail - 145) / (Math.max(...x) - Math.min(...x)),
          ((free - 96) * 0.848) / (Math.max(...y) - Math.min(...y)),
          11000,
        )
      : Math.min(6100, Math.max(avail * 4.7, h * 4.25))
    return clamp({ center: real ? [lng, lat - 14 / scale] : [c.point[0], c.point[1] - 24 / scale], scale })
  }
  const fly = (target: View) => {
    cancelAnimationFrame(frame.current)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setView(target)
      return
    }
    const start = performance.now()
    const step = (now: number) => {
      const n = Math.min(1, (now - start) / 450),
        t = 1 - (1 - n) ** 3
      const mix = (a: number, b: number) => a + (b - a) * t
      setView({
        scale: mix(view.scale, target.scale),
        center: [mix(view.center[0], target.center[0]), mix(view.center[1], target.center[1])],
      })
      if (n < 1) frame.current = requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }
  useLayoutEffect(() => {
    if (!w || isLive) return
    cancelAnimationFrame(frame.current)
    setView(fit())
  }, [size, real, plan, p.members, isLive, walking])
  useEffect(() => {
    if (w && !isLive) fly(fit())
  }, [selected])
  useEffect(() => {
    setGeo(!plan.members.every((m, i) => m.origin.name === preset[i]?.origin.name))
  }, [plan.members])
  const screen = (pt: Point) => project(pt, view, w, h)
  const center = screen(c.point)
  const dx = Math.min(300, Math.max(75, avail * 0.29)),
    dy = Math.min(245, (h - (mobile ? 64 : 124)) * 0.29)
  const diagram = [
    [1, -0.96],
    [-0.95, -0.76],
    [-1, 0.78],
    [0.88, 0.92],
    [0, -1.22],
    [0, 1.23],
  ]
  const coords = visible.map((m, i): Point => {
    if (real) return screen(m.origin.point)
    const factor = view.scale / fit().scale
    return [center[0] + dx * diagram[i][0] * factor, center[1] + dy * diagram[i][1] * factor]
  })
  const segments = useMemo(() => {
    if (!real || isLive || walking || draft) return []
    const flat = traces(c).map(({ owner, points }) => ({
      owner,
      points: points.map((q) => project(q, { scale: view.scale, center: c.point }, 0, 0)),
    }))
    const paths = active >= 0 ? flat.map((t) => t.points) : separateRoutes(flat, mobile ? 5.2 : 6.2)
    return paths.map((points, i) => ({ owner: flat[i].owner, points }))
  }, [real, isLive, walking, draft, c, view.scale, active, mobile])
  const roads = segments.map(({ owner, points }) => ({
    owner,
    points: points.map(([x, y]): Point => [x + center[0], y + center[1]]),
  }))
  const lines = real
    ? roads.map(({ owner, points }) => ({ owner, path: 'M' + points.join(' L') }))
    : coords.map((q, owner) => ({ owner, path: diagramPath(q, center) }))
  if (active >= 0) lines.sort((a, b) => Number(a.owner === active) - Number(b.owner === active))
  const zoom = (by: number) => {
    if (!isLive) return fly(clamp({ ...view, scale: view.scale * by }))
    const map = api.current
    if (!map) return
    const current = map.getZoom(),
      next = current + Math.sign(by - 1)
    if (!draft && !walking && !pick) {
      if (by > 1 && current <= map.wwgDefaultZoom + 0.05)
        return map.setZoomAndCenter(next, c.point, false, 210)
      if (by < 1 && current > map.wwgDefaultZoom && next <= map.wwgDefaultZoom + 0.05) return map.wwgFit()
    }
    map.setZoom(next)
  }
  return (
    <div ref={parent} className={'mapStage ' + (pick ? 'picking' : '')}>
      <div className="activeMap" ref={stage} />
      {isLive ? (
        <MapGuard onFailure={p.onFailure}>
          <RasterPalette />
          <LiveMap
            p={p}
            c={c}
            register={register}
            reach={reach}
            walking={walking}
            active={active}
            toggle={toggle}
            streets={streets}
          />
        </MapGuard>
      ) : (
        <>
          <BaseMap width={w} height={h} {...view} />
          <div
            className="surface"
            onWheel={(e) => zoom(e.deltaY < 0 ? 1.2 : 0.83)}
            onDoubleClick={() => zoom(1.4)}
            onPointerDown={(e) => {
              cancelAnimationFrame(frame.current)
              drag.current = { x: e.clientX, y: e.clientY, v: view, moved: false }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d) return
              const x = d.x - e.clientX,
                y = d.y - e.clientY
              if (Math.abs(x) + Math.abs(y) > 4) d.moved = true
              if (d.moved)
                setView(clamp({ scale: d.v.scale, center: unproject(w / 2 + x, h / 2 + y, d.v, w, h) }))
            }}
            onPointerCancel={() => (drag.current = undefined)}
            onPointerUp={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              if (pick && drag.current && !drag.current.moved)
                p.onPoint(unproject(e.clientX - r.left, e.clientY - r.top, view, w, h))
              drag.current = undefined
            }}
          />
          {walking && (
            <div className="pointer-events-none absolute inset-0">
              <svg width={w} height={h}>
                <polygon
                  points={reach.map(screen).join(' ')}
                  fill="#7243fc30"
                  stroke="#794bff"
                  strokeWidth="2"
                  strokeDasharray="6 4"
                />
              </svg>
              <button
                className="walkCenter"
                style={{ left: center[0], top: center[1] }}
                onClick={p.onDetails}
              >
                {c.name}
              </button>
              {p.venues.map((v, i) => {
                const [left, top] = screen(v.point)
                return (
                  <button
                    key={i}
                    style={{ left, top }}
                    onClick={() => p.onVenue(v)}
                    title={v.name}
                    className="venueDot"
                  >
                    {i + 1}
                  </button>
                )
              })}
            </div>
          )}
          {!pick && !walking && w > 0 && (
            <div
              key={c.name + plan.preference + plan.scene + p.iteration}
              className="pointer-events-none absolute inset-0"
            >
              <svg
                width={w}
                height={h}
                className="routes"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              >
                {!draft &&
                  lines.map(({ owner, path }, i) => (
                    <path
                      key={i}
                      d={path}
                      stroke="white"
                      strokeWidth={mobile ? 6.5 : 8}
                      opacity={active >= 0 && active !== owner ? 0.4 : 1}
                    />
                  ))}
                {!draft &&
                  lines.map(({ owner, path }, i) => (
                    <g
                      key={owner + '-' + i}
                      opacity={active >= 0 && active !== owner ? 0.17 : 1}
                      style={{ '--i': owner } as React.CSSProperties}
                    >
                      <path
                        d={path}
                        stroke={routeInk(visible[owner].color)}
                        strokeWidth={(mobile ? 3.6 : 4.6) + (owner === active ? 1 : 0)}
                        className="trace"
                        pathLength={1}
                      />
                      {!real && (
                        <path
                          d={path}
                          stroke="#fff"
                          opacity=".82"
                          strokeWidth="2.2"
                          strokeDasharray="4 32"
                          className="flow"
                        />
                      )}
                    </g>
                  ))}
                {real &&
                  coords.map(([x, y], i) => (
                    <circle key={i} cx={x} cy={y} r={3} fill={routeInk(visible[i].color)} />
                  ))}
              </svg>
              {real ? (
                <GeoLabels
                  coords={coords}
                  center={center}
                  c={c}
                  roads={roads.flatMap((t) => t.points)}
                  people={visible}
                  draft={draft}
                  active={active}
                  onDetails={p.onDetails}
                  toggle={toggle}
                  full={p.full}
                />
              ) : (
                <>
                  {coords.map(([left, top], i) => (
                    <button
                      key={visible[i].id}
                      style={{ left, top }}
                      aria-pressed={active === i}
                      onClick={() => toggle(i)}
                      className={'originPoint ' + (active >= 0 && active !== i ? 'mutedRoute' : '')}
                    >
                      <Bubble member={visible[i]} minutes={c.routes[i].minutes} />
                    </button>
                  ))}
                  <div style={{ left: center[0], top: center[1] }} className="hub">
                    <HubPin c={c} onDetails={p.onDetails} />
                  </div>
                </>
              )}
            </div>
          )}
          <a
            className="attribution"
            target="_blank"
            rel="noreferrer"
            href="https://www.openstreetmap.org/copyright"
          >
            演示地图 · © OpenStreetMap contributors
          </a>
        </>
      )}
      {active >= 0 && (
        <div className="routeFocus mapFloat">
          <button title="通勤明细" onClick={p.onDetails}>
            <i style={{ background: routeInk(visible[active].color) }} />
            <b>{visible[active].name}</b>
            <span>{c.routes[active].lines?.join(' → ') || modes[visible[active].mode].name}</span>
            <strong>{c.routes[active].minutes} 分钟</strong>
            <ChevronRight size={14} />
          </button>
          <button aria-label="显示全部路线" onClick={() => setFocused(-1)}>
            全部
            <X size={14} />
          </button>
        </div>
      )}
      {active < 0 && !draft && !pick && (!isLive || plan.live) && (
        <div className="views mapFloat">
          {!isLive && (
            <button
              aria-pressed={!walkMode && !geo}
              onClick={() => {
                setWalkMode(false)
                setGeo(false)
              }}
            >
              <Orbit />
              汇聚示意
            </button>
          )}
          <button
            aria-pressed={!walkMode && (geo || isLive)}
            onClick={() => {
              setWalkMode(false)
              setGeo(true)
            }}
          >
            <Route />
            通勤路径
          </button>
          <button aria-pressed={walkMode} onClick={() => setWalkMode(true)}>
            <Footprints />
            步行圈
          </button>
          {isLive && !walking && (
            <>
              <i className="mapDivider" />
              <button
                className="roadSwitch"
                title={streets ? '隐藏道路和地点标注' : '显示道路'}
                aria-pressed={streets}
                onClick={() => showStreets(!streets)}
              >
                <RoadMap />
                路网
              </button>
            </>
          )}
        </div>
      )}
      {walking && (
        <span className="mapNote">
          <Footprints size={14} />
          {sampling
            ? '正在采样步行路线…'
            : !isLive
              ? '步行 10 分钟估算 · 演示'
              : reach.length
                ? '步行 10 分钟估算 · 方向采样'
                : '步行采样不足 · 仅显示 800 米半径'}
        </span>
      )}
      {real && !walking && !pick && !isLive && !draft && (
        <span className="mapNote">
          <Route size={14} />
          {c.routes.some((r) => r.paths?.length)
            ? '地铁轨道示例 · 仅展示已收录区段'
            : '暂无演示轨迹 · 请使用实时导航'}
        </span>
      )}
      {isLive && !draft && !walking && !pick && c.routes.some((r) => !r.paths?.length && r.distance > 0) && (
        <button className="mapNote" onClick={p.onDetails}>
          <Route size={14} />
          部分轨迹缺失 · 查看导航
        </button>
      )}
      {pick && (
        <div className="pickTip mapFloat">
          <Crosshair size={18} />
          点击地图设置{pick.name}的出发地
          <button title="取消选点" onClick={p.cancel}>
            <X size={18} />
          </button>
        </div>
      )}
      <div className="tools">
        <button title={p.full ? '返回面板' : '全屏地图'} onClick={p.expand}>
          {p.full ? <Minimize /> : <Maximize />}
        </button>
        <button title="回到全局" onClick={() => (isLive ? api.current?.wwgFit?.() : fly(fit()))}>
          {isLive ? <Layers /> : <LocateFixed />}
        </button>
        <div>
          <button title="放大" onClick={() => zoom(1.32)}>
            <Plus />
          </button>
          <button title="缩小" onClick={() => zoom(0.75)}>
            <Minus />
          </button>
        </div>
      </div>
    </div>
  )
}
