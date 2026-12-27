import type { Point, Settings } from '../types'

// JS API 2.0 owns one global instance per page. Do not silently reuse a prior user's Key.
const host = globalThis as typeof globalThis & {
  AMap?: any
  _AMapSecurityConfig?: { securityJsCode: string } | { serviceHost: string }
  onGatherMapReady?: (error?: unknown) => void
}
let pending: Promise<any> | undefined
let credentials = ''

// The JS API requires the fixed /_AMapService prefix. Resolve a same-origin
// proxy against the site root, independently of any GitHub Pages subdirectory.
function proxyAddress(input: string) {
  const invalid = new Error('高德代理请填写 HTTPS 服务地址或本站的 /_AMapService')
  let url: URL
  try {
    url = /^\/(?!\/)/.test(input) ? new URL(input, location.origin) : new URL(input)
  } catch {
    throw invalid
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw invalid
  if (url.username || url.password || url.search || url.hash) throw invalid
  const path = url.pathname.replace(/\/+$/, '') || '/_AMapService'
  if (!path.endsWith('/_AMapService')) throw invalid
  return url.origin + path
}

export function loadAMap(settings: Settings): Promise<any> {
  const key = settings.key.trim()
  if (!key) return Promise.reject(new Error('请配置高德 Web 端 JS API Key'))
  const proxy = settings.serviceHost?.trim()
  let config: { serviceHost: string } | { securityJsCode: string }
  try {
    config = proxy ? { serviceHost: proxyAddress(proxy) } : { securityJsCode: settings.security.trim() }
  } catch (error) {
    return Promise.reject(error)
  }
  const signature = JSON.stringify([key, config])
  if (pending) {
    if (credentials !== signature) return Promise.reject(new Error('更换高德密钥或代理后请刷新页面'))
    return pending
  }
  credentials = signature
  // Configure exactly one authentication mode before injecting the SDK script.
  // https://lbs.amap.com/api/javascript-api-v2/guide/abc/jscode
  host._AMapSecurityConfig = config
  pending = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    const timer = setTimeout(() => finish(new Error('高德地图加载超时')), 12000)
    function finish(error?: Error) {
      clearTimeout(timer)
      delete host.onGatherMapReady
      script.onerror = null
      if (error) {
        script.remove()
        reject(error)
      } else resolve(host.AMap)
    }
    host.onGatherMapReady = (error) => {
      if (error || !host.AMap?.Map || !host.AMap?.plugin)
        finish(new Error('高德加载失败，请核对 JS API Key 与域名'))
      else finish()
    }
    script.onerror = () => finish(new Error('无法连接高德地图，请检查网络与域名限制'))
    script.async = true
    script.src =
      'https://webapi.amap.com/maps?' + new URLSearchParams({ v: '2.0', key, callback: 'onGatherMapReady' })
    document.head.appendChild(script)
  }).catch((error) => {
    pending = undefined
    throw error
  })
  return pending
}

const plugins = new Map<string, Promise<void>>()
export async function service(name: string, options: Record<string, unknown>) {
  if (!pending) throw new Error('请先加载高德地图')
  const sdk = await pending
  if (!sdk[name]) {
    if (!plugins.has(name)) {
      const ready = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('高德插件加载超时')), 9000)
        sdk.plugin(['AMap.' + name], () => {
          clearTimeout(timer)
          if (sdk[name]) resolve()
          else reject(new Error('高德插件不可用'))
        })
      })
      plugins.set(
        name,
        ready.finally(() => plugins.delete(name)),
      )
    }
    await plugins.get(name)
  }
  return new sdk[name](options)
}

export class NoData extends Error {}
type Callback<T> = (status: string, result: T) => void
export function request<T>(action: string, start: (done: Callback<T>) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('高德' + action + '超时，请稍后重试')), 9000)
    try {
      start((status, result) => {
        clearTimeout(timer)
        if (status === 'complete' && result) resolve(result)
        else if (status === 'no_data') reject(new NoData('未找到' + action + '结果'))
        else {
          // Only expose documented error identifiers, never a raw response or a key.
          const code = String(typeof result === 'string' ? result : (result as { info?: string })?.info)
          const reason = /^[A-Z][A-Z_0-9]{3,50}$/.test(code) ? code : '请检查密钥、网络与服务配额'
          reject(new Error('高德' + action + '失败，' + reason))
        }
      })
    } catch {
      clearTimeout(timer)
      reject(new Error('高德' + action + '调用失败'))
    }
  })
}

export type LocationValue =
  | string
  | Point
  | {
      getLng?: () => number
      getLat?: () => number
      lng?: number
      lat?: number
    }

export function pointOf(input?: LocationValue): Point | undefined {
  if (!input) return
  const pair =
    typeof input === 'string'
      ? input.split(',')
      : Array.isArray(input)
        ? input
        : [input.getLng?.() ?? input.lng, input.getLat?.() ?? input.lat]
  if (
    pair.length !== 2 ||
    pair.some((n) => n == null || (typeof n !== 'number' && (typeof n !== 'string' || !n.trim())))
  )
    return
  const [lng, lat] = pair.map(Number)
  if (Math.abs(lng) <= 180 && Math.abs(lat) <= 90 && (lng || lat)) return [lng, lat]
}
