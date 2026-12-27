import { describe, expect, it } from 'vitest'
import worker, { type Env } from '../server/worker'

const en: Env = {
  AMAP_KEY: 'public-js-key',
  AMAP_SECURITY_CODE: 'server-secret',
  SITE_ORIGIN: 'https://site.example',
  AI_STARTED_AT: '2026-12-27T12:40:00Z',
  MAP_LIMIT: { limit: async () => ({ success: true }) },
  AI_LIMIT: { limit: async () => ({ success: true }) },
}
const call = (
  path: string,
  method = 'GET',
  headers: Record<string, string> = { Origin: en.SITE_ORIGIN },
  env = en,
) => worker.fetch(new Request('https://worker.example' + path, { method, headers }), env)

describe('public edge', () => {
  it('serves the SDK key to the site without returning encrypted configuration', async () => {
    const cfg = await call('/api/config')
    expect(cfg.headers.get('Access-Control-Allow-Origin')).toBe(en.SITE_ORIGIN)
    const value = await cfg.json()
    expect(value.key).toBe(en.AMAP_KEY)
    expect(JSON.stringify(value)).not.toContain(en.AMAP_SECURITY_CODE)
    const health = await (await call('/health', 'GET', {})).text()
    expect(health).not.toContain(en.AMAP_KEY)
    expect(health).not.toContain(en.AMAP_SECURITY_CODE)
    expect(
      (await (await call('/api/config', 'GET', undefined, { ...en, AMAP_SECURITY_CODE: '' })).json()).key,
    ).toBe('')
  })
  it('accepts preflights and the JSONP referrer, rejects absent or unrelated sites', async () => {
    expect((await call('/api/explain', 'OPTIONS')).status).toBe(204)
    expect((await call('/api/config', 'GET', {})).status).toBe(403)
    expect((await call('/api/config', 'GET', { Referer: en.SITE_ORIGIN + '/' })).status).toBe(200)
    expect(
      (await call('/api/config', 'GET', { Origin: en.SITE_ORIGIN + '.example', Referer: en.SITE_ORIGIN }))
        .status,
    ).toBe(403)
    expect((await call('/api/explain')).status).toBe(405)
  })
  it('checks separate rate limits before accessing services', async () => {
    const denied = { limit: async () => ({ success: false }) }
    const env = { ...en, MAP_LIMIT: denied, AI_LIMIT: denied }
    expect((await call('/_AMapService/v3/place/text', 'GET', undefined, env)).status).toBe(429)
    expect((await call('/api/explain', 'POST', undefined, env)).status).toBe(429)
  })
})
