/** Calls to our own backend. The browser never talks to Sign-Speak directly and never sees the key. */

export type KeyState = 'missing' | 'wrong_type' | 'valid' | 'invalid' | 'unreachable'

export interface ServerStatus {
  keyState: KeyState
  model: string
  maxClipSeconds: number
  officialApi: boolean
}

export interface TranslationJob {
  id: string
  status: 'queued' | 'in_progress' | 'completed' | 'failed' | 'canceled'
  model: string
  text: string | null
  billedSeconds: number | null
  error: { code: string; message: string } | null
}

export interface Clip {
  /** Sent as the idempotency key: the same clip is never billed twice. */
  id: string
  blob: Blob
  seconds: number
}

export class RequestError extends Error {
  code: string
  requestId: string | null

  constructor(code: string, message: string, requestId: string | null = null) {
    super(message)
    this.name = 'RequestError'
    this.code = code
    this.requestId = requestId
  }
}

export async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 30_000): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs)
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout

  let response: Response
  try {
    response = await fetch(path, { ...init, signal })
  } catch (error) {
    if (init.signal?.aborted) throw error
    throw new RequestError(timeout.aborted ? 'timeout' : 'offline', 'The SignBridge server did not answer.')
  }

  const body: unknown = await response.json().catch(() => null)
  if (response.ok && body) return body as T
  const error = (body as { error?: { code: string; message: string; requestId: string | null } } | null)?.error
  throw new RequestError(error?.code ?? 'offline', error?.message ?? `HTTP ${response.status}`, error?.requestId ?? null)
}

export const getStatus = () => request<ServerStatus>('/api/status')

export const createTranslation = (clip: Clip, signal: AbortSignal) =>
  request<TranslationJob>(
    '/api/translations',
    {
      method: 'POST',
      body: clip.blob,
      signal,
      headers: {
        'Content-Type': clip.blob.type || 'application/octet-stream',
        'X-Clip-Id': clip.id,
        'X-Clip-Seconds': clip.seconds.toFixed(2),
      },
    },
    120_000,
  )

export const getTranslation = (id: string, signal: AbortSignal) =>
  request<TranslationJob>(`/api/translations/${encodeURIComponent(id)}`, { signal })

export const cancelTranslation = (id: string) =>
  request<TranslationJob>(`/api/translations/${encodeURIComponent(id)}/cancel`, { method: 'POST' })
