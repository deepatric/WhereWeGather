import { deflateSync, inflateSync } from 'fflate'
import { evaluate } from '../engine/metrics'
import type { Member, Mode, Point, Route, Scene, Venue } from '../types'
import type { ReportData } from './template'

const prefix = '#plan='
const maxHash = 4096
const maxBytes = 8192
const modes: Mode[] = ['transit', 'driving', 'riding', 'walking']
const scenes: Scene[] = ['food', 'coffee', 'shopping', 'games', 'park']

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('聚会方案格式无效或内容过长，请导出 HTML 文件。')
}

function tuple(value: unknown, min: number, max = min): unknown[] {
  check(Array.isArray(value) && value.length >= min && value.length <= max)
  return value
}

function label(value: unknown, max: number): string {
  check(typeof value === 'string' && value.trim() && value.length <= max)
  check(!/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value))
  return value
}

function amount(value: unknown, min: number, max: number, integral = false): number {
  check(typeof value === 'number' && value >= min && value <= max && (!integral || Number.isInteger(value)))
  return value
}

function choice<T extends string>(value: unknown, choices: T[]): T {
  const item = choices.find((item) => item === value)
  check(item)
  return item
}

function point(x: unknown, y: unknown): Point {
  return [amount(x, -180, 180), amount(y, -90, 90)]
}

// v2 adds generation provenance and plain-text menu references. Both versions
// store only a presentation snapshot. It can render or re-share the report but cannot
// re-plan trips: no origin coordinates, addresses, IDs, route traces or credentials.
function unpack(value: unknown): ReportData {
  const [version, scene, city, live, created, hub, people, shops, summary, ai] = tuple(value, 9, 10)
  check(
    typeof live === 'boolean' &&
      ((version === 1 && ai === undefined) || (version === 2 && (ai === null || typeof ai === 'boolean'))),
  )
  const [name, x, y] = tuple(hub, 3)
  const routes: Route[] = []
  const members: Member[] = tuple(people, 2, 6).map((person, i) => {
    const [nick, emoji, color, origin, mode, minutes, transfers] = tuple(person, 7)
    check(typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color))
    check(mode === 'transit' || transfers === 0)
    routes.push({
      distance: 0,
      minutes: amount(minutes, 0, 10080, true),
      transfers: amount(transfers, 0, 50, true),
    })
    return {
      id: String(i + 1),
      name: label(nick, 32),
      emoji: label(emoji, 32),
      color,
      mode: choice(mode, modes),
      origin: { name: label(origin, 180), point: [0, 0] },
    }
  })
  // Never trust a supplied score or mean. Recompute from the validated rows.
  const candidate = evaluate({ name: label(name, 160), point: point(x, y), popularity: 0 }, routes, 'fair')
  const venues: Venue[] = tuple(shops, 0, 3).map((shop) => {
    const [title, lng, lat, distance, price, rating, tags, coupon, dishes, source] = tuple(
      shop,
      version === 1 ? 8 : 10,
    )
    check(!live || coupon === null)
    const sourceLabel = source == null ? undefined : label(source, 100)
    check(!sourceLabel || !/https?:|javascript:|data:|\/\/|[<>]/i.test(sourceLabel))
    return {
      name: label(title, 160),
      point: point(lng, lat),
      distance: amount(distance, 0, 800, true),
      price: price === null ? undefined : amount(price, 0, 1_000_000),
      rating: rating === null ? undefined : amount(rating, 0, 5),
      tags: tuple(tags, 0, 2).map((tag) => label(tag, 60)),
      coupon: coupon === null ? undefined : label(coupon, 100),
      signature: dishes == null ? undefined : tuple(dishes, 0, 2).map((item) => label(item, 60)),
      sourceLabel,
      fit: 0,
      popularity: 0,
    }
  })
  return {
    members,
    candidate,
    venues,
    scene: choice(scene, scenes),
    city: label(city, 64),
    live,
    ai: typeof ai === 'boolean' ? ai : undefined,
    created: label(created, 80),
    explanation: tuple(summary, 3).map((s) => label(s, 300)),
  }
}

function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...deflateSync(bytes, { level: 9 })))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export function shareUrl(data: ReportData, base: string): string {
  const { scene, city, live, created, candidate, members, venues, explanation } = data
  const people = members.map((member, i) => {
    const route = candidate.routes[i]
    return [
      member.name,
      member.emoji,
      member.color,
      member.origin.name,
      route.lines?.[0] === '全程步行' ? 'walking' : member.mode,
      route.minutes,
      route.transfers,
    ]
  })
  const shops = venues
    .slice(0, 3)
    .map((v) => [
      v.name,
      ...v.point,
      v.distance,
      v.price ?? null,
      v.rating ?? null,
      v.tags.filter((tag) => !/^步行\s*\d+/.test(tag)).slice(0, 2),
      live ? null : (v.coupon ?? null),
      v.signature?.slice(0, 2) ?? null,
      v.sourceLabel ?? null,
    ])
  const payload = [
    2,
    scene,
    city,
    live,
    created,
    [candidate.name, ...candidate.point],
    people,
    shops,
    explanation,
    data.ai ?? null,
  ]
  unpack(payload)
  const bytes = new TextEncoder().encode(JSON.stringify(payload))
  check(bytes.byteLength <= maxBytes)
  const hash = prefix + encode(bytes)
  check(hash.length <= maxHash)
  const url = new URL(base)
  check(url.protocol === 'https:' || url.protocol === 'http:')
  return url.origin + url.pathname + hash
}

export function readShare(hash: string): ReportData | null {
  try {
    if (hash.length > maxHash || !hash.startsWith(prefix)) return null
    const encoded = hash.slice(prefix.length)
    if (!/^[\w-]+$/.test(encoded)) return null
    const raw = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))
    const packed = Uint8Array.from(raw, (char) => char.charCodeAt(0))
    // fflate truncates to a supplied buffer. Reserve a sentinel byte to detect overflow.
    const bytes = inflateSync(packed, { out: new Uint8Array(maxBytes + 1) })
    if (bytes.length > maxBytes || encode(bytes) !== encoded) return null
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return unpack(JSON.parse(json))
  } catch {
    return null
  }
}
