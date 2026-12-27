import { useLayoutEffect, useRef } from 'react'
import type { Point } from '../types'
import atlasURL from '../data/map.json?url'

/**
 * Offline schematic of Nanjing. Vector data © OpenStreetMap contributors,
 * ODbL 1.0, via Geofabrik. See docs/map.md for the data format.
 */
interface View {
  width: number
  height: number
  center: Point
  scale: number
}
type Canvas = CanvasRenderingContext2D
const layers = [
  'block',
  'campus',
  'wood',
  'park',
  'water',
  'river',
  'stream',
  'rail',
  'local',
  'third',
  'second',
  'main',
  'exp',
  'ramp',
] as const
type Layer = (typeof layers)[number]
interface Atlas {
  paths: Record<Layer, Path2D>
  roads: [string, number, number, number, number, number][]
  metro: [string, number, number][]
}

let pending: Promise<Atlas> | undefined
function loadAtlas() {
  return (pending ??= fetch(atlasURL)
    .then((response) => response.json())
    .then((data) => {
      const paths = {} as Atlas['paths']
      for (const key of layers) paths[key] = new Path2D(data[key])
      return { paths, roads: data.roads, metro: data.metro }
    })
    .catch((error) => {
      pending = undefined
      throw error
    }))
}

// A local alignment is sufficient for a city-scale illustration.
const mapX = (lng: number) => (lng - 118.5053) * 10000
const mapY = (lat: number) => ((32.2078 - lat) * 10000) / 0.848
const marks: [
  string,
  number,
  number,
  'area' | 'green' | 'water' | 'station' | 'landmark' | 'island',
  number?,
  number?,
][] = [
  ['长  江', 118.7071, 32.0727, 'water', 0, -51],
  ['长  江', 118.6563, 31.9783, 'water', 4400, -43],
  ['长  江', 118.816, 32.1546, 'water', 3200, 5],
  ['玄武湖', 118.799, 32.0727, 'water'],
  ['鼓楼区', 118.7553, 32.0752, 'area'],
  ['玄武区', 118.8094, 32.0529, 'area'],
  ['建邺区', 118.7401, 32.0103, 'area'],
  ['秦淮区', 118.814, 32.0183, 'area'],
  ['雨花台区', 118.7657, 31.9691, 'area'],
  ['栖霞区', 118.8878, 32.118, 'area'],
  ['江宁区', 118.8534, 31.95, 'area'],
  ['浦口区', 118.6271, 32.0575, 'area'],
  ['江心洲', 118.6991, 32.0237, 'island', 0, -47],
  ['紫金山', 118.849, 32.0693, 'green'],
  ['南京站', 118.7965, 32.0878, 'station'],
  ['南京南站', 118.7973, 31.9706, 'station'],
  ['雨花台风景区', 118.7822, 31.9972, 'green'],
  ['中山陵', 118.853, 32.057, 'landmark'],
  ['莫愁湖', 118.763, 32.034, 'water', 3800],
  ['老门东', 118.79, 32.0134, 'landmark', 4300],
  ['清凉山公园', 118.7609, 32.0519, 'green', 4200],
  ['南京博物院', 118.8254, 32.04, 'landmark', 4800],
  ['南京大学', 118.776, 32.057, 'landmark', 5800],
  ['阅江楼', 118.7445, 32.0922, 'landmark', 5000],
  ['奥体中心', 118.725, 32.0094, 'landmark', 6000],
  ['红山森林动物园', 118.8079, 32.0976, 'green', 6000],
  ['总统府', 118.797, 32.044, 'landmark', 6800],
  ['明孝陵', 118.8396, 32.0581, 'landmark', 6300],
  ['鱼嘴湿地公园', 118.6882, 31.9633, 'green'],
  ['绿博园', 118.723, 32.0299, 'green'],
  ['仙林湖', 118.9711, 32.1138, 'water'],
  ['燕子矶公园', 118.823, 32.1465, 'green', 7000],
  ['牛首山', 118.7449, 31.9171, 'green'],
  ['老山国家森林公园', 118.582, 32.0984, 'green'],
  ['大连山', 118.9755, 32.004, 'green'],
  ['栖霞山', 118.9671, 32.1595, 'green'],
  ['羊山公园', 118.9401, 32.111, 'green', 5200],
  ['月牙湖', 118.826, 32.028, 'water', 6200],
  ['将军山', 118.77, 31.9375, 'green', 5600],
  ['百家湖', 118.814, 31.9396, 'water'],
  ['聚宝山公园', 118.8675, 32.0967, 'green', 4000],
  ['龙王山', 118.7096, 32.18, 'green'],
  ['幕府山', 118.7954, 32.125, 'green'],
]
const tones = {
  area: '#7d899c',
  island: '#8895a6',
  water: '#5798be',
  green: '#579974',
  station: '#577fb1',
  landmark: '#9482af',
  road: '#9ca6b2',
  metro: '#7f98b5',
}
const icons = {
  station: 'M-3 -4h6v6h-6ZM-2.7 4l1.7-2M2.7 4L1 2M-3 0h6',
  green: 'M0 -4L-3 1H-2L-3 2H3L2 1H3ZM0 2V4',
  landmark: 'M-3.8 -1.5L0 -4L3.8 -1.5ZM-2 0V2M0 0V2M2 0V2M-4 3.5H4',
  metro: 'M-3 3V-3L0 .8L3 -3V3',
}

function drawLabels(ctx: Canvas, atlas: Atlas, view: View, w: number, h: number) {
  const z = view.scale,
    factor = z / 10000
  const dx = w / 2 - mapX(view.center[0]) * factor
  const dy = h / 2 - mapY(view.center[1]) * factor
  const boxes: number[][] = []
  const names = new Set<string>()
  function label(text: string, x0: number, y0: number, kind: keyof typeof tones, deg = 0) {
    const x = x0 * factor + dx,
      y = y0 * factor + dy
    if (x < -50 || x > w + 50 || y < -50 || y > h + 50) return
    const size =
      kind === 'area'
        ? z > 6000
          ? 17
          : 15
        : kind === 'road'
          ? z > 6400
            ? 11
            : 10
          : kind === 'metro'
            ? 11
            : 12
    const icon = kind in icons ? icons[kind as keyof typeof icons] : null
    const width = text.length * size + (icon ? 18 : 0)
    const angle = (deg * Math.PI) / 180
    const sin = Math.abs(Math.sin(angle)),
      cos = Math.abs(Math.cos(angle))
    const pad = kind === 'area' ? 11 : kind === 'road' ? 7 : 6
    const rx = (cos * width + sin * size) / 2 + pad
    const ry = (sin * width + cos * size) / 2 + pad
    if (boxes.some(([u, v, a, b]) => Math.abs(x - u) < rx + a && Math.abs(y - v) < ry + b)) return
    boxes.push([x, y, rx, ry])
    names.add(text)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(angle)
    ctx.font = (kind === 'area' ? '600 ' : '500 ') + size + 'px "PingFang SC","Microsoft YaHei",sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.strokeStyle = kind === 'water' ? '#dbf4ffb0' : '#fffffff0'
    ctx.lineWidth = kind === 'area' ? 3.6 : 2.8
    ctx.strokeText(text, icon ? 9 : 0, 0)
    ctx.fillStyle = tones[kind]
    ctx.fillText(text, icon ? 9 : 0, 0)
    if (icon) {
      ctx.translate(6 - width / 2, 0)
      ctx.beginPath()
      ctx.arc(0, 0, 7, 0, Math.PI * 2)
      ctx.fill()
      ctx.lineWidth = 1.3
      ctx.strokeStyle = '#fff'
      ctx.stroke()
      ctx.stroke(new Path2D(icon))
    }
    ctx.restore()
  }
  for (const [text, lng, lat, kind, min, angle] of marks) {
    if (!min || min <= z) label(text, mapX(lng), mapY(lat), kind, angle)
  }
  for (const [name, x, y, angle, len, rank] of atlas.roads) {
    if (!names.has(name) && rank < (z > 6000 ? 4 : 3) && len * factor > name.length * 13)
      label(name, x, y, 'road', angle)
  }
  if (z >= 4900) {
    for (const [name, x, y] of atlas.metro) {
      if (!names.has(name) && !['鼓楼', '夫子庙', '仙林中心', '新街口'].includes(name))
        label(name, x, y, 'metro')
    }
  }
}

function paint(canvas: HTMLCanvasElement, view: View, atlas: Atlas, margin: number) {
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) return
  const ctx = context
  const w = view.width + margin * 2,
    h = view.height + margin * 2
  const dpr = Math.min(2, window.devicePixelRatio || 1, 4096 / Math.max(w, h))
  canvas.width = Math.round(dpr * w)
  canvas.height = Math.round(dpr * h)
  canvas.style.width = w + 'px'
  canvas.style.height = h + 'px'
  ctx.scale(dpr, dpr)
  ctx.fillStyle = '#f0f2f5'
  ctx.fillRect(0, 0, w, h)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.save()
  const factor = view.scale / 10000
  ctx.translate(w / 2, h / 2)
  ctx.scale(factor, factor)
  ctx.translate(-mapX(view.center[0]), -mapY(view.center[1]))
  const thickness = Math.max(0.72, Math.min(1.7, Math.sqrt(view.scale / 4650)))
  function stroke(layer: Layer, color: string, px: number) {
    ctx.lineWidth = (px * thickness) / factor
    ctx.strokeStyle = color
    ctx.stroke(atlas.paths[layer])
  }
  function fill(layer: Layer, color: string) {
    ctx.fillStyle = color
    ctx.fill(atlas.paths[layer], 'evenodd')
  }
  fill('block', '#e5e9ed')
  fill('campus', '#ece9ef')
  fill('park', '#d1efd9')
  fill('wood', '#bae8ce')
  stroke('river', '#b2dff6', 2)
  stroke('stream', '#bfe4f6', 1)
  fill('water', '#acddf7')
  stroke('rail', '#c4ccd5', 1.6)
  ctx.setLineDash([4 / factor, 5 / factor])
  stroke('rail', '#f9fbfc', 0.9)
  ctx.setLineDash([])
  stroke('local', '#fff', 1.35)
  stroke('third', '#fff', 2.25)
  stroke('second', '#d9dfe4', 4.1)
  stroke('main', '#d9dfe4', 5.3)
  stroke('second', '#ffffff', 3.2)
  stroke('main', '#ffffff', 4.5)
  stroke('ramp', '#fff', 3.1)
  stroke('exp', '#fff', 5.4)
  stroke('ramp', '#ffe7a6', 1.6)
  stroke('exp', '#ffdf8b', 3.1)
  ctx.restore()
  drawLabels(ctx, atlas, view, w, h)
}

/** Keep an overscanned bitmap while dragging, then refresh at the final zoom. */
export function BaseMap({ width, height, center, scale }: View) {
  const element = useRef<HTMLCanvasElement>(null)
  const painted = useRef<View>()
  const [lng, lat] = center
  const margin = 112
  useLayoutEffect(() => {
    const canvas = element.current
    if (!canvas || !width || !height) return
    let active = true,
      timer = 0
    const view: View = { width, height, center: [lng, lat], scale }
    const old = painted.current
    const ratio = old ? scale / old.scale : 1
    const dx = old ? (old.center[0] - lng) * scale : 0
    const dy = old ? ((lat - old.center[1]) * scale) / 0.848 : 0
    const repaint = () =>
      loadAtlas()
        .then((atlas) => {
          if (!active) return
          paint(canvas, view, atlas, margin)
          painted.current = view
          canvas.style.transform = 'none'
        })
        .catch(() => {
          if (active) canvas.setAttribute('aria-label', '南京演示底图加载失败')
        })
    if (
      old &&
      old.width === width &&
      old.height === height &&
      ratio < 1.25 &&
      Math.abs(dx) + width / 2 < (width / 2 + margin) * ratio &&
      Math.abs(dy) + height / 2 < (height / 2 + margin) * ratio
    ) {
      canvas.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + ratio + ')'
      if (Math.abs(ratio - 1) > 0.01) timer = window.setTimeout(repaint, 120)
    } else {
      void repaint()
    }
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [width, height, lng, lat, scale])
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        background: '#f0f2f5',
      }}
    >
      <canvas
        ref={element}
        aria-label="南京演示底图"
        style={{ position: 'absolute', top: -margin, left: -margin, maxWidth: 'none' }}
      />
    </div>
  )
}
