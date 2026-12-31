import type { Config } from './config.ts'
import { ApiError } from './errors.ts'

/**
 * Client for the Sign-Speak REST API (https://docs.sign-speak.com).
 *
 * Translation (video to text) and generation (text to a signing avatar) are background jobs.
 * Speech (POST /audio/speech) answers at once with an MP3.
 *
 *   POST /sign/translations or /sign/generations -> 202, status "queued"
 *   GET  .../{id}                                -> poll until completed, failed or canceled
 *
 * Live recognition is a WebRTC call. The server mints a client secret and does the
 * signaling, so no credential of any kind reaches the browser:
 *   POST   /realtime/client_secrets -> one-time secret and ICE servers
 *   POST   /realtime/calls          -> SDP offer in, SDP answer out
 *   PATCH  /realtime/calls/{id}     -> ICE candidates
 *   DELETE /realtime/calls/{id}     -> hang up
 */

export type JobStatus = 'queued' | 'in_progress' | 'completed' | 'failed' | 'canceled'

interface JobError {
  code: string
  message: string
}

/** The fields of Sign-Speak's job objects that SignBridge uses. */
interface SignJob {
  id: string
  status: JobStatus
  model: string
  text?: string | null
  output?: { url: string } | null
  usage?: { input_seconds: number } | null
  error?: JobError | null
}

/** What our own API returns to the browser. */
export interface Translation {
  id: string
  status: JobStatus
  model: string
  text: string | null
  billedSeconds: number | null
  error: JobError | null
}

export interface Signing {
  id: string
  status: JobStatus
  error: JobError | null
}

export interface LiveSecret {
  secret: string
  iceServers: { urls: string | string[]; username?: string; credential?: string }[]
}

export type KeyState = 'missing' | 'wrong_type' | 'valid' | 'invalid' | 'unreachable'

const CREATE_TIMEOUT_MS = 90_000
const READ_TIMEOUT_MS = 20_000
const MAX_ATTEMPTS = 3
const MAX_RETRY_WAIT_MS = 5_000

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

interface RequestOptions {
  body?: string
  contentType?: string
  /** Used instead of the secret key, for calls that must be made with a client secret. */
  bearer?: string
  headers?: Record<string, string>
  timeoutMs?: number
  attempts?: number
}

export class SignSpeakClient {
  #config: Config

  constructor(config: Config) {
    this.#config = config
  }

  /** Checks the key with GET /models, which lists the catalog and runs no inference. */
  async checkKey(): Promise<KeyState> {
    const { apiKey } = this.#config
    if (!apiKey) return 'missing'
    if (apiKey.startsWith('s8k_admin_') || apiKey.startsWith('s8k_cs_')) return 'wrong_type'
    try {
      await this.#send('GET', '/models')
      return 'valid'
    } catch (error) {
      if (error instanceof ApiError && error.code === 'invalid_api_key') return 'invalid'
      return 'unreachable'
    }
  }

  /**
   * Starts a translation. The clip id doubles as the Idempotency-Key, so sending
   * the same clip twice returns the first job and is billed once.
   */
  async createTranslation(clip: Buffer, mimeType: string, clipId: string): Promise<Translation> {
    const job = await this.#json<SignJob>('POST', '/sign/translations', {
      body: JSON.stringify({
        model: this.#config.model,
        input: { data: clip.toString('base64'), mime_type: mimeType },
        response_format: 'json',
      }),
      headers: { 'Idempotency-Key': clipId },
      timeoutMs: CREATE_TIMEOUT_MS,
    })
    return toTranslation(job)
  }

  async getTranslation(id: string): Promise<Translation> {
    return toTranslation(await this.#json<SignJob>('GET', `/sign/translations/${encodeURIComponent(id)}`))
  }

  async cancelTranslation(id: string): Promise<Translation> {
    return toTranslation(await this.#json<SignJob>('POST', `/sign/translations/${encodeURIComponent(id)}/cancel`))
  }

  /** Asks the avatar to sign an English text. */
  async createSigning(text: string, idempotencyKey: string): Promise<Signing> {
    const job = await this.#json<SignJob>('POST', '/sign/generations', {
      body: JSON.stringify({ model: this.#config.avatarModel, input: { text }, avatar: this.#config.avatar }),
      headers: { 'Idempotency-Key': idempotencyKey },
    })
    return toSigning(job)
  }

  async getSigning(id: string): Promise<Signing> {
    return toSigning(await this.#json<SignJob>('GET', `/sign/generations/${encodeURIComponent(id)}`))
  }

  /** Downloads a finished avatar video. Its link is short-lived, so a fresh one is requested each time. */
  async getSigningVideo(id: string): Promise<Buffer> {
    const job = await this.#json<SignJob>('GET', `/sign/generations/${encodeURIComponent(id)}`)
    if (!job.output) throw new ApiError(409, 'not_ready', 'The video is not ready.')
    // The link points at Sign-Speak's storage and carries its own signature: the key must not be sent there.
    const response = await fetch(job.output.url, { signal: AbortSignal.timeout(READ_TIMEOUT_MS) }).catch(() => null)
    if (!response?.ok) {
      throw new ApiError(502, 'upstream_unreachable', 'Could not download the video.', { retryable: true })
    }
    return Buffer.from(await response.arrayBuffer())
  }

  /** Says an English text. Returns MP3 audio. */
  async createSpeech(text: string): Promise<Buffer> {
    const response = await this.#send('POST', '/audio/speech', {
      body: JSON.stringify({ model: 'tts.1', input: text, voice: 'default-female' }),
    })
    return Buffer.from(await response.arrayBuffer())
  }

  async createLiveSecret(handsFree: boolean): Promise<LiveSecret> {
    const { model, interimModel } = this.#config
    const minted = await this.#json<{
      client_secret: { value: string }
      ice_servers: LiveSecret['iceServers']
    }>('POST', '/realtime/client_secrets', {
      body: JSON.stringify({
        session: {
          modalities: ['slr'],
          slr: {
            model,
            fps: 30,
            interim: { model: interimModel, rate_hz: 3 },
            ...(handsFree && { sign_activity_detection: { enabled: true, autotrigger: true } }),
          },
        },
      }),
      headers: handsFree ? { 'Sign-Speak-Beta': 'sign-activity-detection' } : {},
    })
    return { secret: minted.client_secret.value, iceServers: minted.ice_servers }
  }

  /** Opens the call. A client secret works once, so this is never repeated automatically. */
  async openCall(secret: string, offer: string): Promise<{ callId: string; answer: string }> {
    const response = await this.#send('POST', '/realtime/calls', {
      body: offer,
      contentType: 'application/sdp',
      bearer: secret,
      attempts: 1,
    })
    const callId = /\/realtime\/calls\/([A-Za-z0-9_-]+)$/.exec(response.headers.get('location') ?? '')?.[1]
    if (!callId) throw new ApiError(502, 'live_unavailable', 'Sign-Speak returned no call address.')
    return { callId, answer: await response.text() }
  }

  async addCandidates(secret: string, callId: string, fragment: string): Promise<void> {
    await this.#send('PATCH', `/realtime/calls/${callId}`, {
      body: fragment,
      contentType: 'application/trickle-ice-sdpfrag',
      bearer: secret,
    })
  }

  async hangUp(callId: string): Promise<void> {
    await this.#send('DELETE', `/realtime/calls/${callId}`)
  }

  async #json<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    return (await (await this.#send(method, path, options)).json()) as T
  }

  async #send(method: string, path: string, options: RequestOptions = {}): Promise<Response> {
    if (!this.#config.apiKey) {
      throw new ApiError(503, 'not_configured', 'The server has no Sign-Speak API key.')
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${options.bearer ?? this.#config.apiKey}`,
      ...options.headers,
    }
    if (options.body) headers['Content-Type'] = options.contentType ?? 'application/json'

    for (let attempt = 1; ; attempt++) {
      let failure: ApiError
      let retryAfterMs = 0
      try {
        const response = await fetch(this.#config.baseUrl + path, {
          method,
          headers,
          body: options.body,
          redirect: 'error',
          signal: AbortSignal.timeout(options.timeoutMs ?? READ_TIMEOUT_MS),
        })
        if (response.ok) return response
        failure = await toApiError(response)
        retryAfterMs = (Number(response.headers.get('retry-after')) || 0) * 1000
      } catch (error) {
        const timedOut = error instanceof Error && error.name === 'TimeoutError'
        failure = timedOut
          ? new ApiError(504, 'upstream_timeout', 'Sign-Speak took too long to answer.', { retryable: true })
          : new ApiError(502, 'upstream_unreachable', 'Could not reach Sign-Speak.', { retryable: true })
      }

      // Repeating is safe: job creation carries an Idempotency-Key, and an unused client secret costs nothing.
      const lastAttempt = attempt >= (options.attempts ?? MAX_ATTEMPTS)
      if (!failure.retryable || lastAttempt || retryAfterMs > MAX_RETRY_WAIT_MS) throw failure
      await wait(Math.max(retryAfterMs, 400 * 2 ** (attempt - 1)))
    }
  }
}

function toJobError(job: SignJob): JobError | null {
  return job.error ? { code: job.error.code, message: job.error.message } : null
}

function toTranslation(job: SignJob): Translation {
  return {
    id: job.id,
    status: job.status,
    model: job.model,
    text: job.text ?? null,
    billedSeconds: job.usage?.input_seconds ?? null,
    error: toJobError(job),
  }
}

function toSigning(job: SignJob): Signing {
  return { id: job.id, status: job.status, error: toJobError(job) }
}

/** Maps Sign-Speak's documented error codes (docs.sign-speak.com/guides/errors) to ours. */
async function toApiError(response: Response): Promise<ApiError> {
  let code = ''
  let message = ''
  let requestId = response.headers.get('request-id')
  try {
    const body = (await response.json()) as {
      error?: { code?: string; message?: string }
      request_id?: string
    }
    code = body.error?.code ?? ''
    message = body.error?.message ?? ''
    requestId = body.request_id ?? requestId
  } catch {
    // Not JSON, for example an error page from a gateway. The status code is enough.
  }

  const { status } = response
  const options = { requestId }
  if (status === 401) {
    return new ApiError(502, 'invalid_api_key', 'Sign-Speak rejected the API key.', options)
  }
  if (status === 402) {
    return new ApiError(402, code || 'insufficient_credits', message || 'The account has no credits left.', options)
  }
  if (status === 429 && code === 'quota_exceeded') {
    return new ApiError(429, 'quota_exceeded', message || 'The usage quota is used up.', options)
  }
  if (status === 429) {
    return new ApiError(429, 'rate_limited', message || 'Too many requests.', { ...options, retryable: true })
  }
  if (status >= 500) {
    return new ApiError(503, code || 'overloaded', message || 'Sign-Speak is busy.', { ...options, retryable: true })
  }
  return new ApiError(status, code || 'request_failed', message || `Sign-Speak answered ${status}.`, options)
}
