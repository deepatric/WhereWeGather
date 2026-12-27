import type { Settings } from '../types'

export type Deployment = {
  base: string
  key: string
  ai: boolean
  aiUntil: string
  model: string
}

export const publicBase =
  import.meta.env.VITE_SERVICE_BASE ||
  (location.origin === 'https://deepatric.github.io' && location.pathname.startsWith('/WhereWeGather/')
    ? 'https://where-we-gather-api.pages.dev'
    : '')

export const demoOnly = new URLSearchParams(location.search).get('demo') === '1'

export async function connect(base: string): Promise<Deployment> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 7000)
  try {
    const url = new URL('/api/config', base)
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      throw new Error()
    const res = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      redirect: 'error',
      credentials: 'omit',
    })
    if (!res.ok) throw new Error()
    const { key, ai, aiUntil, model } = await res.json()
    if (typeof key !== 'string' || !key.trim()) throw new Error()
    return { base: url.origin, key, ai: ai === true, aiUntil, model }
  } finally {
    clearTimeout(timer)
  }
}

export function effective(personal: Settings, deployment?: Deployment): Settings {
  return {
    ...personal,
    key: personal.key || deployment?.key || '',
    serviceHost: personal.key ? undefined : deployment?.base,
    llmProxy: !personal.llmKey && deployment?.ai ? deployment.base : undefined,
  }
}
