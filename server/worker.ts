import { amapProxy } from './amapProxy'
export { ModelBudget } from './budget'
import { aiConfig, explainRequest, type AIEnv } from './explain'

interface Limit {
  limit(input: { key: string }): Promise<{ success: boolean }>
}
export type Env = AIEnv & {
  AMAP_KEY: string
  AMAP_SECURITY_CODE: string
  SITE_ORIGIN: string
  MAP_LIMIT: Limit
  AI_LIMIT: Limit
}
function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } })
}
function source(request: Request) {
  const origin = request.headers.get('Origin')
  if (origin) return origin
  try {
    return new URL(request.headers.get('Referer') || '').origin
  } catch {
    return ''
  }
}

async function handle(request: Request, env: Env, path: string, ready: boolean) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 })
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
  if (path === '/api/config' && request.method === 'GET') {
    return json({ key: ready ? env.AMAP_KEY.trim() : '', ...aiConfig(env) })
  }
  if (path === '/api/explain') {
    if (request.method !== 'POST') return json({ error: 'POST_REQUIRED' }, 405)
    if (!(await env.AI_LIMIT.limit({ key: ip })).success) return json({ error: 'AI_RATE_LIMIT' }, 429)
    return explainRequest(request, env)
  }
  if (path.startsWith('/_AMapService/')) {
    if (!(await env.MAP_LIMIT.limit({ key: ip })).success) return json({ info: 'MAP_RATE_LIMIT' }, 429)
    return amapProxy(request, env)
  }
  return json({ error: 'NOT_FOUND' }, 404)
}
export default {
  async fetch(request: Request, env: Env) {
    const path = new URL(request.url).pathname
    const ready = !!(env.AMAP_KEY?.trim() && env.AMAP_SECURITY_CODE?.trim())
    if (path === '/health' && request.method === 'GET')
      return json({ map: ready, ...aiConfig(env), now: new Date().toISOString() })
    if (!env.SITE_ORIGIN || source(request) !== env.SITE_ORIGIN) return json({ error: 'FORBIDDEN' }, 403)
    let response: Response
    try {
      response = await handle(request, env, path, ready)
    } catch {
      response = json({ error: 'UNAVAILABLE' }, 503)
    }
    const headers = new Headers(response.headers)
    headers.set('Access-Control-Allow-Origin', env.SITE_ORIGIN)
    headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With, Accept')
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    headers.set('Vary', 'Origin, Referer')
    headers.set('Cache-Control', 'private, no-store')
    return new Response(response.body, { status: response.status, headers })
  },
}
