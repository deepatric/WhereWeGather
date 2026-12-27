import { instructions } from './prompt'
import type { Candidate, Member, Scene, Settings, Venue } from '../types'
import { themes, visitIdea } from '../report/story'

export const llmDefaults = {
  openai: {
    model: 'gpt-5.6-sol',
    endpoint: 'https://api.openai.com/v1/chat/completions',
  },
  gemini: {
    model: 'gemini-3.1-flash-lite',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
  },
}

function parseSentences(text: unknown, c: Candidate, place: Venue | undefined, scene: Scene): string[] {
  const output: unknown =
    typeof text === 'string' ? JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')) : text
  if (
    !Array.isArray(output) ||
    output.length !== 3 ||
    !output.every(
      (line) =>
        typeof line === 'string' &&
        line.trim() &&
        line.length <= 180 &&
        !/[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]|https?:\/\/|必点|保证有|一定有|限时抢|优惠券|已预订|榜单第/iu.test(
          line,
        ),
    )
  )
    throw new Error('解读格式异常')
  const compact = (s: string) => s.normalize('NFKC').replace(/\s/g, '')
  const textPlan = compact(output.join(''))
  if (!textPlan.includes(compact(c.name))) throw new Error('解读缺少集合点')
  if (place) {
    const walk = [...textPlan.matchAll(/(\d+)米/g)].map((m) => Number(m[1]))
    if (
      !textPlan.includes(compact(place.name)) ||
      (place.distance > 0 && !walk.length) ||
      walk.some((m) => m !== place.distance)
    ) {
      throw new Error('解读与目的地或距离不符')
    }
    if (scene === 'food' || scene === 'coffee') {
      if (
        !/问|看看|菜单|如果|有的话|要是/.test(textPlan) ||
        (place.signature?.length && !place.signature.some((item) => textPlan.includes(compact(item))))
      ) {
        throw new Error('缺少可核对的点单建议')
      }
    }
  }
  return output.map((line) => line.trim())
}

// Provider failures propagate to the caller, which retains the local three-sentence explanation.
export async function generateExplanation(
  settings: Settings,
  c: Candidate,
  members: Member[],
  venues: Venue[],
  scene: Scene,
): Promise<string[]> {
  const key = settings.llmKey.trim()
  const proxy = !key && settings.llmProxy?.trim()
  if (!key && !proxy) throw new Error('尚未设置模型密钥')
  const defaults = llmDefaults[settings.provider]
  const model = settings.model.trim() || defaults.model
  const url = proxy
    ? new URL('/api/explain', new URL(proxy, globalThis.location?.href))
    : new URL((settings.endpoint.trim() || defaults.endpoint).replace('{model}', encodeURIComponent(model)))
  if (
    url.username ||
    url.password ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  ) {
    throw new Error('模型接口请使用 HTTPS 或本机地址')
  }
  // The model gets no names of people, origin addresses, coordinates or raw route traces.
  const input = JSON.stringify({
    scene,
    theme: themes[scene],
    groupSize: members.length,
    meetingPoint: c.name,
    meanMinutes: Math.round(c.mean),
    maxMinutes: c.max,
    gapMinutes: c.max - c.min,
    fairness: c.score,
    routes: c.routes.map(({ minutes, transfers, lines }, i) => ({
      mode: lines?.[0] === '全程步行' ? 'walking' : members[i].mode,
      minutes,
      transfers,
    })),
    places: venues.slice(0, 1).map(({ name, distance, price, tags, signature }) => ({
      name,
      meters: distance,
      price,
      tags: tags.slice(0, 3),
      signature: signature?.slice(0, 2),
    })),
    visitIdea: visitIdea(scene, members.length, venues[0]),
  })
  const headers = new Headers({ 'Content-Type': 'application/json' })
  const gemini = settings.provider === 'gemini'
  if (!proxy) {
    if (gemini) headers.set('x-goog-api-key', key)
    else headers.set('Authorization', 'Bearer ' + key)
  }
  const body = gemini
    ? {
        systemInstruction: { parts: [{ text: instructions }] },
        contents: [{ role: 'user', parts: [{ text: input }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            minItems: 3,
            maxItems: 3,
          },
        },
      }
    : {
        model,
        messages: [
          { role: 'system', content: instructions },
          { role: 'user', content: input },
        ],
      }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), proxy ? 25000 : 15000)
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: proxy ? input : JSON.stringify(body),
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    })
    if (!response.ok) throw new Error('模型暂时不可用')
    const result = await response.json()
    return parseSentences(
      proxy
        ? result.sentences
        : gemini
          ? result.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text).join('')
          : result.choices?.[0]?.message?.content,
      c,
      venues[0],
      scene,
    )
  } finally {
    clearTimeout(timer)
  }
}
