import { afterEach, describe, expect, it, vi } from 'vitest'
import { amapProxy } from '../server/amapProxy'

const env = { AMAP_KEY: 'demo-public-key', AMAP_SECURITY_CODE: 'test-server-only' }
const base = 'https://gather.example/_AMapService/'
const query = 'key=' + env.AMAP_KEY
const source = 'https://test.example'

function call(path: string, init?: RequestInit) {
  return amapProxy(new Request(base + path, init), env)
}

function intercept(response: Response = Response.json({ status: '1' })) {
  const server = vi.fn(async (_url: string, _options: RequestInit) => response)
  vi.stubGlobal('fetch', server)
  return server
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('高德安全代理', () => {
  it('兼容输入提示插件附加的相同 Key，拒绝替换 Key', async () => {
    const server = intercept()
    const path = 'v3/assistant/inputtips?' + query + '&'
    expect((await call(path + query + '&callback=jsonp_1234_')).status).toBe(200)
    expect((await call(path + 'key=other')).status).toBe(400)
    expect(server).toHaveBeenCalledTimes(1)
  })
  it('保留 JS API 编码和顺序，注入服务器安全码，只透传源站', async () => {
    const server = intercept(
      new Response('{"status":"1"}', {
        headers: {
          'Set-Cookie': 'test-only=1',
          'X-Debug': env.AMAP_SECURITY_CODE,
        },
      }),
    )
    const path = 'v3/place/around?' + query + '&kw=A+B%20C%2f%26%3D&location=118.7%2C32.1'
    const response = await call(path, {
      headers: {
        Origin: source,
        Referer: source + '/private?unrelated=secret',
        Cookie: 'ignore=1',
        Authorization: 'test-only',
      },
    })
    const [[target, options]] = server.mock.calls
    expect(target).toBe('https://restapi.amap.com/' + path + '&jscode=' + env.AMAP_SECURITY_CODE)
    expect(options.redirect).toBe('manual')
    expect(Object.fromEntries(new Headers(options.headers))).toEqual({
      origin: source,
      referer: source + '/',
    })
    expect(await response.json()).toEqual({ status: '1' })
    expect(response.headers.has('set-cookie')).toBe(false)
    expect(response.headers.has('x-debug')).toBe(false)
    expect(response.headers.get('cache-control')).toContain('no-store')
  })

  it('脚本请求没有 Origin 时保留 Referer 来源并校验 JSONP 包装', async () => {
    const server = intercept(new Response('/**/ AMap.jsonp_122_({"status":"1","name":"<桥>"});'))
    const response = await call('v3/assistant/inputtips?' + query + '&callback=AMap.jsonp_122_', {
      headers: { Referer: source + '/app/' },
    })
    expect(new Headers(server.mock.calls[0][1].headers).get('Referer')).toBe(source + '/')
    expect(response.headers.get('content-type')).toContain('javascript')
    expect(await response.text()).toBe('AMap.jsonp_122_({"status":"1","name":"\\u003c桥>"});')
  })

  it('允许表单 POST，逆地址编码中文和分隔符不被二次转义', async () => {
    const server = intercept()
    const body = query + '&location=118.7%2C32.1&city=%E5%8D%97%E4%BA%AC'
    const response = await call('v3/geocode/regeo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body,
    })
    expect(response.status).toBe(200)
    expect(server.mock.calls[0][0]).toBe(
      'https://restapi.amap.com/v3/geocode/regeo?jscode=' + env.AMAP_SECURITY_CODE,
    )
    expect(server.mock.calls[0][1]).toMatchObject({ method: 'POST', body })
  })

  it.each([
    'v3/geocode/geo',
    'v3/place/text',
    'v3/place/detail',
    'v3/direction/transit/integrated',
    'v3/direction/driving',
    'v3/direction/walking',
    'v4/direction/bicycling',
    'v5/direction/walking',
  ])('支持公开服务 %s', async (path) => {
    const server = intercept()
    expect((await call(path + '?' + query)).status).toBe(200)
    expect(new URL(server.mock.calls[0][0]).origin).toBe('https://restapi.amap.com')
  })

  it('仅样式服务使用 webapi，允许二进制样式数据', async () => {
    const bytes = new Uint8Array([7, 2, 1, 254, 255])
    const server = intercept(new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } }))
    const response = await call('v4/map/styles?' + query + '&styleid=whitesmoke')
    expect(new URL(server.mock.calls[0][0]).origin).toBe('https://webapi.amap.com')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes)
  })

  it.each([
    ['v3/place/text?key=another-app', 403],
    ['v3/place/text?key=x&' + query, 400],
    ['v3/place/text?' + query + '&J%53code=override', 400],
    ['v3/place/text?' + query + '&callback=foo%28%29', 400],
    ['v3/place/text?' + query + '&callback=a.constructor', 400],
    ['v3/place/text?' + query + '&callback=a&callback=b', 400],
    ['v3/place/text?' + query + '&jsonp=foo', 400],
    ['v3/batch?' + query, 404],
    ['v3/place/text%2Fextra?' + query, 404],
    ['../v3/place/text?' + query, 404],
    ['https://unknown.example/v3/place/text?' + query, 404],
  ] as const)('拒绝无效请求 %s 且不消耗配额', async (path, status) => {
    const server = intercept()
    expect((await call(path)).status).toBe(status)
    expect(server).not.toHaveBeenCalled()
  })

  it('拒绝不一致来源、未配置环境、越限请求或混入表单的重复参数', async () => {
    const server = intercept()
    const path = 'v3/geocode/geo?' + query
    expect((await call(path, { headers: { Origin: source, Referer: 'https://other.example' } })).status).toBe(
      403,
    )
    expect((await call(path, { method: 'DELETE' })).status).toBe(405)
    expect((await call(path, { method: 'POST', body: query })).status).toBe(400)
    expect((await call(path, { method: 'POST', body: 'x'.repeat(32769) })).status).toBe(413)
    expect(
      (await call(path, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } }))
        .status,
    ).toBe(415)
    expect((await amapProxy(new Request(base + path), { ...env, AMAP_SECURITY_CODE: '' })).status).toBe(503)
    expect(server).not.toHaveBeenCalled()
  })

  it('拦截重定向、非 JSON 响应、回调劫持和安全码回显，不泄露错误上下文', async () => {
    for (const response of [
      Response.redirect('https://other.example'),
      new Response('<html>Bad gateway</html>'),
      new Response('other({"status":"1"});'),
      new Response('cb({"status":"1"});other({});'),
      Response.json({ message: env.AMAP_SECURITY_CODE }),
      new Response(JSON.stringify({ message: env.AMAP_SECURITY_CODE }).replace('test', '\\u0074est')),
    ]) {
      intercept(response)
      const result = await call('v3/place/text?' + query + '&callback=cb')
      expect(result.status).toBe(502)
      expect(await result.text()).not.toContain(env.AMAP_SECURITY_CODE)
      expect(result.headers.has('location')).toBe(false)
    }
  })

  it('上游超时时终止转发并返回 504', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      (_url: string, options: RequestInit) =>
        new Promise((_resolve, reject) =>
          options.signal?.addEventListener('abort', () => reject(new Error())),
        ),
    )
    const response = call('v3/place/text?' + query)
    await vi.advanceTimersByTimeAsync(8000)
    expect((await response).status).toBe(504)
  })
})
