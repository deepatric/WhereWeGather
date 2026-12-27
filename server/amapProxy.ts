// Only expose the services used by this app. In particular, do not proxy batch
// requests, arbitrary hosts, other developers' keys or upstream redirects.
// https://lbs.amap.com/api/javascript-api-v2/guide/abc/jscode
const prefix = '/_AMapService/'
const style = 'v4/map/styles'
const services = new Set([
  'v3/log/init',
  'v3/assistant/inputtips',
  'v3/geocode/geo',
  'v3/geocode/regeo',
  'v3/config/district',
  'v3/place/text',
  'v3/place/around',
  'v3/place/detail',
  'v5/place/text',
  'v5/place/around',
  'v5/place/detail',
  'v3/direction/transit/integrated',
  'v3/direction/driving',
  'v3/direction/walking',
  'v4/direction/bicycling',
  'v5/direction/transit/integrated',
  'v5/direction/driving',
  'v5/direction/walking',
  'v5/direction/bicycling',
  style,
])

const json = 'application/json; charset=utf-8'
const js = 'application/javascript; charset=utf-8'
function reply(body: BodyInit, status: number, type = json) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': type,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

function failure(status: number, info: string) {
  return reply(JSON.stringify({ status: '0', info }), status)
}

// The deployment layer checks the application origin allowlist. Forward only
// that origin for AMap domain verification, never the page path, cookies or auth.
function sourceHeaders(request: Request) {
  const headers = new Headers()
  const origin = request.headers.get('Origin')
  const referer = request.headers.get('Referer')
  const site = (raw: string) => {
    const url = new URL(raw)
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error()
    return url.origin
  }
  const source = origin ? site(origin) : referer ? site(referer) : undefined
  if (source) {
    if (origin && referer && site(referer) !== source) throw new Error()
    if (origin) headers.set('Origin', source)
    headers.set('Referer', source + '/')
  }
  return headers
}

function validCallback(name: string) {
  return (
    name.length <= 128 &&
    name
      .split('.')
      .every(
        (part) =>
          /^[a-zA-Z_$][\w$]*$/.test(part) &&
          !/^(?:constructor|prototype|__proto__|eval|Function|setTimeout|setInterval)$/.test(part),
      )
  )
}

class TooLarge extends Error {}

async function readLimited(input: Request | Response, max: number) {
  if (Number(input.headers.get('Content-Length')) > max) throw new TooLarge()
  const reader = input.body?.getReader()
  if (!reader) return new ArrayBuffer(0)
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      throw new TooLarge()
    }
    chunks.push(value)
  }
  const data = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    data.set(chunk, offset)
    offset += chunk.length
  }
  return data.buffer
}

// Never serve arbitrary upstream script as JSONP. Accept plain JSON or the
// precise requested callback, then reconstruct the wrapper from parsed data.
function jsonReply(text: string, callback: string | null, code: string) {
  let payload = text.trim()
  if (callback) {
    payload = payload.replace(/^\/\*\*\/\s*/, '')
    if (payload.startsWith(callback)) {
      const call = payload.slice(callback.length).trim().replace(/;$/, '').trim()
      if (!call.startsWith('(') || !call.endsWith(')')) throw new Error()
      payload = call.slice(1, -1)
    }
  }
  const value = JSON.parse(payload)
  if (!value || typeof value !== 'object') throw new Error()
  const clean = JSON.stringify(value)
  if (clean.includes(code)) throw new Error()
  if (!callback) return reply(clean, 200)
  const escaped = clean
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
  return reply(callback + '(' + escaped + ');', 200, js)
}

export async function amapProxy(
  request: Request,
  env: { AMAP_KEY: string; AMAP_SECURITY_CODE: string },
): Promise<Response> {
  const key = env.AMAP_KEY?.trim()
  const code = env.AMAP_SECURITY_CODE?.trim()
  if (!key || !code) return failure(503, 'AMAP_PROXY_NOT_CONFIGURED')
  if (request.method !== 'GET' && request.method !== 'POST') return failure(405, 'METHOD_NOT_ALLOWED')
  const url = new URL(request.url)
  const path = url.pathname.slice(prefix.length).replace(/\/$/, '')
  if (!url.pathname.startsWith(prefix) || !services.has(path)) return failure(404, 'UNSUPPORTED_SERVICE')
  if (url.search.length > 16384) return failure(414, 'QUERY_TOO_LONG')
  let headers: Headers
  try {
    headers = sourceHeaders(request)
  } catch {
    return failure(403, 'INVALID_SOURCE')
  }
  let body: string | undefined
  if (request.method === 'POST') {
    const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
    if (type !== 'application/x-www-form-urlencoded' && type !== 'text/plain')
      return failure(415, 'FORM_DATA_REQUIRED')
    try {
      body = new TextDecoder('utf-8', { fatal: true }).decode(await readLimited(request, 32768))
    } catch (error) {
      return error instanceof TooLarge ? failure(413, 'BODY_TOO_LARGE') : failure(400, 'INVALID_BODY')
    }
    headers.set('Content-Type', 'application/x-www-form-urlencoded; charset=utf-8')
  }

  // Decode for validation only. Reserializing the actual request can change
  // plus signs, spaces, delimiters and the JS API's percent-encoded parameters.
  const params = new URLSearchParams()
  for (const input of [url.searchParams, new URLSearchParams(body)]) {
    for (const [name, value] of input) {
      if (!/^[a-zA-Z0-9_.-]+$/.test(name)) return failure(400, 'INVALID_PARAMETER')
      const lower = name.toLowerCase()
      if (lower === 'jscode' || lower === 'jsonp') return failure(400, 'RESERVED_PARAMETER')
      if (lower === 'key' || lower === 'callback') {
        // AutoComplete in JS API 2.0 repeats the same key in its GET query.
        // A duplicate is allowed only for this plugin and only if both are ours.
        if (
          path === 'v3/assistant/inputtips' &&
          request.method === 'GET' &&
          name === 'key' &&
          params.get('key') === key &&
          value === key
        )
          continue
        if (name !== lower || params.has(lower)) return failure(400, 'INVALID_PARAMETER')
        params.set(name, value)
      }
    }
  }
  if (params.get('key') !== key) return failure(403, 'INVALID_APPLICATION_KEY')
  const callback = params.get('callback')
  if (callback !== null && !validCallback(callback)) return failure(400, 'INVALID_CALLBACK')

  const host = path === style ? 'https://webapi.amap.com/' : 'https://restapi.amap.com/'
  const target = host + path + (url.search ? url.search + '&' : '?') + 'jscode=' + encodeURIComponent(code)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 7500)
  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body,
      redirect: 'manual',
      signal: controller.signal,
      credentials: 'omit',
    })
    if (!upstream.ok) {
      await upstream.body?.cancel()
      if (upstream.status === 429) return failure(429, 'AMAP_RATE_LIMIT')
      return failure(502, 'AMAP_UNAVAILABLE')
    }
    const bytes = await readLimited(upstream, 8 * 1024 * 1024)
    const text = new TextDecoder().decode(bytes)
    if (text.includes(code)) return failure(502, 'AMAP_INVALID_RESPONSE')
    const mime = upstream.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
    if (
      path === style &&
      !callback &&
      (mime === 'application/octet-stream' || mime === 'application/x-protobuf')
    )
      return reply(bytes, 200, mime)
    return jsonReply(text, callback, code)
  } catch {
    return controller.signal.aborted ? failure(504, 'AMAP_TIMEOUT') : failure(502, 'AMAP_INVALID_RESPONSE')
  } finally {
    clearTimeout(timer)
  }
}
