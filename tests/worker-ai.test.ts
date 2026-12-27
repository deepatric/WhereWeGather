import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { aiConfig, explainRequest, type AIEnv } from '../server/explain'
import { generateExplanation } from '../src/services/llm'
import { demoVenues, preset } from '../src/data/demo'
import { demoPlan } from '../src/engine'
import { ModelBudget } from '../server/budget'

const stamp = '2026-12-27T12:40:00Z'
const start = Date.parse(stamp)
const end = Date.parse('2027-01-11T12:40:00Z')
const sample = {
  scene: 'food',
  theme: '干饭聚餐',
  groupSize: 2,
  meetingPoint: '新街口',
  meanMinutes: 24,
  maxMinutes: 28,
  gapMinutes: 8,
  fairness: 95,
  routes: [
    { mode: 'transit', minutes: 20, transfers: 0 },
    { mode: 'walking', minutes: 28, transfers: 0 },
  ],
  places: [{ name: '梧桐小馆', meters: 180, price: 35, tags: ['面馆'], signature: ['锅贴'] }],
  visitIdea: '不要直接转发这段文字',
}
const reply = [
  '咱们在新街口碰头，平均约 24 分钟。',
  '人齐一起步行 180 米。',
  '到了梧桐小馆，先问问有没有锅贴。',
]
const completion = { choices: [{ message: { content: JSON.stringify(reply) } }] }
const run = vi.fn(async (_model: string, _input: Record<string, unknown>): Promise<unknown> => completion)
const env: AIEnv = { AI: { run }, AI_STARTED_AT: stamp }
function request(body: unknown = sample, type = 'application/json') {
  return new Request('https://proxy.example.org/api/explain', {
    method: 'POST',
    headers: { 'content-type': type },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(start)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  run.mockReset()
})

describe('托管解读的固定有效期', () => {
  it('按第一次上线的 UTC 时间计满 15 天，边界严格右开', async () => {
    expect(aiConfig(env, start - 1).ai).toBe(false)
    expect(aiConfig(env, start)).toEqual({
      ai: true,
      aiUntil: '2027-01-11T12:40:00.000Z',
      model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    })
    expect(aiConfig({ ...env, AI_STARTED_AT: new Date(start).toISOString() }, end - 1).ai).toBe(true)
    expect(aiConfig(env, end).ai).toBe(false)
    vi.setSystemTime(end)
    expect((await explainRequest(request(), env)).status).toBe(410)
    expect(
      (await explainRequest(request(), { ...env, AI_PROVIDER: 'openai', OPENAI_API_KEY: 'test' })).status,
    ).toBe(410)
    expect(run).not.toHaveBeenCalled()
  })

  it('未开始、配置错误、缺少绑定或指定 OpenAI 未配密钥都返回 503', async () => {
    for (const invalid of [
      { AI_STARTED_AT: stamp },
      { ...env, AI_STARTED_AT: '' },
      { ...env, AI_STARTED_AT: '2026-02-31T12:00:00Z' },
      { ...env, AI_PROVIDER: 'other' },
      { ...env, AI_PROVIDER: 'openai' },
      { ...env, AI_STARTED_AT: '2027-01-01T00:00:00Z' },
    ]) {
      expect((await explainRequest(request(), invalid)).status).toBe(503)
    }
    expect(run).not.toHaveBeenCalled()
  })

  it('模型完成时已过期也不交付结果', async () => {
    run.mockImplementationOnce(async () => {
      vi.setSystemTime(end)
      return completion
    })
    expect((await explainRequest(request(), env)).status).toBe(410)
  })
})

describe('托管解读的输入、模型与响应', () => {
  it('DeepSeek 每次先占用全站额度，禁用思考，不带昵称、坐标或私人密钥', async () => {
    const reserve = vi.fn(async () => new Response(null, { status: 204 }))
    const provider = {
      ...env,
      AI_PROVIDER: 'deepseek',
      DEEPSEEK_API_KEY: 'test-only',
      MODEL_BUDGET: { idFromName: (name: string) => name, get: () => ({ fetch: reserve }) },
    }
    const send = vi.fn(async (_url: string, _init: RequestInit) => Response.json(completion))
    vi.stubGlobal('fetch', send)
    expect((await explainRequest(request(), provider)).status).toBe(200)
    expect(reserve.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[0])
    const [url, init] = send.mock.calls[0]
    expect(url).toBe('https://api.deepseek.com/chat/completions')
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: 'deepseek-flash',
      thinking: { type: 'disabled' },
      max_tokens: 280,
    })
    expect(String(init.body)).not.toContain('test-only')
    reserve.mockResolvedValueOnce(new Response(null, { status: 429 }))
    expect((await explainRequest(request(), provider)).status).toBe(429)
    vi.setSystemTime(end)
    expect((await explainRequest(request(), provider)).status).toBe(410)
    expect(reserve).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('并发和重新部署累计最多放行 500 次，配置缺失时关闭', async () => {
    const data = new Map<string, number>()
    const state = {
      storage: { kv: { get: (k: string) => data.get(k), put: (k: string, n: number) => data.set(k, n) } },
    }
    const call = new Request('https://budget.internal/reserve', { method: 'POST' })
    expect((await new ModelBudget(state, {}).fetch(call)).status).toBe(429)
    const obj = new ModelBudget(state, { MODEL_CALL_LIMIT: '500' })
    const results = await Promise.all(Array.from({ length: 506 }, () => obj.fetch(call)))
    expect(results.filter((r) => r.ok)).toHaveLength(500)
    expect((await new ModelBudget(state, { MODEL_CALL_LIMIT: '900' }).fetch(call)).status).toBe(429)
    expect([...data]).toEqual([['requests', 500]])
  })
  it('只接收白名单字段，按字节限制流式请求，拦截不一致的通勤数据', async () => {
    for (const extra of [
      { endpoint: 'https://example.org' },
      { prompt: '测试' },
      { groupSize: 6 },
      { scene: 'constructor' },
      { maxMinutes: 29 },
      { fairness: 101 },
      { routes: [{ ...sample.routes[0], origin: '私人住址' }, sample.routes[1]] },
      { places: [{ ...sample.places[0], meters: 801 }] },
      { places: [{ ...sample.places[0], sourceUrl: 'https://example.org' }] },
      { meetingPoint: '<script>' },
    ])
      expect((await explainRequest(request({ ...sample, ...extra }), env)).status).toBe(400)
    expect((await explainRequest(request(sample, 'text/plain'), env)).status).toBe(415)
    expect((await explainRequest(request('聚'.repeat(2500)), env)).status).toBe(413)
    expect(run).not.toHaveBeenCalled()
  })

  it('Workers AI 重建活动建议，模型结果只保留三句话', async () => {
    const response = await explainRequest(request(), env)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ sentences: reply })
    const [model, body] = run.mock.calls[0]
    expect(model).toBe('@cf/meta/llama-3.3-70b-instruct-fp8-fast')
    expect(body.max_tokens).toBe(420)
    expect(JSON.stringify(body)).not.toContain(sample.visitIdea)
    expect(JSON.stringify(body)).toContain('锅贴')
  })
  it('为模型返回的互动建议补齐可核对的集合点、步行距离、分店和菜品', async () => {
    const parts = {
      meet: '先到的人拍张照片发群里',
      walk: '边走边聊聊想吃的口味',
      enjoy: '热气一冒出来就给大家拍张照',
    }
    run.mockResolvedValueOnce({ response: parts })
    const res = await explainRequest(request(), env)
    const { sentences } = await res.json()
    expect(sentences[0]).toContain('新街口')
    expect(sentences[1]).toContain('180 米')
    expect(sentences[2]).toContain('梧桐小馆')
    expect(sentences[2]).toContain('锅贴')
    Object.values(parts).forEach((s, i) => expect(sentences[i]).toContain(s))
    run.mockResolvedValueOnce({ response: { ...parts, walk: '路上先问问今天还有没有锅贴' } })
    const clean = await (await explainRequest(request(), env)).json()
    expect(clean.sentences[1]).not.toContain('锅贴')
    expect(clean.sentences[2]).toContain('锅贴')
    run.mockResolvedValueOnce({ response: { ...parts, walk: '走 50 米' } })
    expect((await explainRequest(request(), env)).status).toBe(502)
  })

  it('联通前端请求、Worker 和模型绑定，确认真实传参可互相解析', async () => {
    const candidate = demoPlan(preset, 'food', 'fair').candidates[0]
    const venues = demoVenues(candidate, 'food')
    const lines = ['新街口集合，平均约 25 分钟。', '一起走 180 米。', `到了${venues[0].name}，先看看菜单。`]
    run.mockResolvedValueOnce({ response: JSON.stringify(lines) })
    vi.stubGlobal('fetch', (url: URL, options: RequestInit) => explainRequest(new Request(url, options), env))
    const result = await generateExplanation(
      {
        key: '',
        security: '',
        city: '南京',
        provider: 'openai',
        endpoint: '',
        model: '',
        llmKey: '',
        llmProxy: 'https://proxy.example.org',
      },
      candidate,
      preset,
      venues,
      'food',
    )
    expect(result).toEqual(lines)
  })

  it('OpenAI 密钥只用在固定域名的请求头，模型绑定不被调用', async () => {
    const send = vi.fn(async (_url: string, _init: RequestInit) => Response.json(completion))
    vi.stubGlobal('fetch', send)
    const provider = { ...env, AI_PROVIDER: 'openai', OPENAI_API_KEY: 'test-secret' }
    const response = await explainRequest(request(), provider)
    expect(await response.json()).toEqual({ sentences: reply })
    expect(aiConfig(provider).model).toBe('gpt-5.6-sol')
    const [url, init] = send.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/chat/completions')
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer test-secret')
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'gpt-5.6-sol', store: false })
    expect(String(init.body)).not.toContain('test-secret')
    expect(run).not.toHaveBeenCalled()
  })

  it('拒绝不可核验的地点、菜单、步行距离、外链或异常输出', async () => {
    for (const invalid of [
      ['上海见。', reply[1], reply[2]],
      [reply[0], '走 380 米。', reply[2]],
      [reply[0], reply[1], '梧桐小馆有披萨。'],
      [reply[0], reply[1], '先问梧桐小馆有没有锅贴 https://bad.example'],
      ['一句话'],
    ]) {
      run.mockResolvedValueOnce({ response: JSON.stringify(invalid) })
      expect((await explainRequest(request(), env)).status).toBe(502)
    }
    run.mockRejectedValueOnce(new Error('sensitive-upstream-error'))
    expect(await (await explainRequest(request(), env)).text()).not.toContain('sensitive-upstream-error')
  })
})
