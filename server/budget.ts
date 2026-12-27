export interface Counter {
  get(key: string): number | undefined
  put(key: string, value: number): void
}

export type Budget = {
  idFromName(name: string): unknown
  get(id: unknown): { fetch(url: string, init: RequestInit): Promise<Response> }
}

// One globally addressed SQLite Durable Object. Synchronous reads and writes
// cannot interleave. The output gate delays replies until the write commits.
// Never refund a timeout: the upstream request may already have been billed.
export class ModelBudget {
  private readonly storage: Counter
  private readonly cap: number
  constructor(state: { storage: { kv: Counter } }, env: { MODEL_CALL_LIMIT?: string }) {
    this.storage = state.storage.kv
    this.cap = Math.min(500, Math.floor(Number(env.MODEL_CALL_LIMIT)))
  }
  async fetch(request: Request) {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/reserve')
      return new Response(null, { status: 404 })
    const used = this.storage.get('requests') ?? 0
    if (!Number.isSafeInteger(used) || used < 0 || !Number.isSafeInteger(this.cap) || used >= this.cap)
      return new Response(null, { status: 429 })
    this.storage.put('requests', used + 1)
    return new Response(null, { status: 204 })
  }
}
