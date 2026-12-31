import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import express, { type NextFunction, type Request, type Response } from 'express'
import { OFFICIAL_BASE_URL, type Config } from './config.ts'
import { ApiError } from './errors.ts'
import { UsageLimiter } from './limits.ts'
import { LiveSessions } from './live.ts'
import { SignSpeakClient, type KeyState, type Signing, type Translation } from './signSpeak.ts'
import { detectVideoType } from './video.ts'

const MAX_CLIP_BYTES = 40 * 1024 * 1024
const MAX_TEXT_CHARACTERS = 500
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const JOB_ID = /^[A-Za-z0-9_-]{4,100}$/
const REMEMBERED_JOBS = 500
const KEY_RECHECK_MS = 30_000

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "img-src 'self' data:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ')

/** Remembers recent jobs, so an identical request joins the first one instead of paying again. */
class JobMemory<T> {
  #jobs = new Map<string, Promise<T>>()
  #limit: number

  constructor(limit = REMEMBERED_JOBS) {
    this.#limit = limit
  }

  get(key: string) {
    return this.#jobs.get(key)
  }

  add(key: string, job: Promise<T>) {
    this.#jobs.set(key, job)
    job.catch(() => this.#jobs.delete(key))
    const oldest = this.#jobs.keys().next().value
    if (this.#jobs.size > this.#limit && oldest !== undefined) this.#jobs.delete(oldest)
  }

  delete(key: string) {
    this.#jobs.delete(key)
  }
}

export function createApp(config: Config, staticDir?: string) {
  const client = new SignSpeakClient(config)
  const live = new LiveSessions(client)
  const limits = {
    clip: new UsageLimiter(config.maxPerHour, config.maxPerDay),
    live: new UsageLimiter(config.maxPerHour, config.maxPerDay),
    signing: new UsageLimiter(config.maxPerHour * 2, config.maxPerDay * 2),
    speech: new UsageLimiter(config.maxPerHour * 2, config.maxPerDay * 2),
  }
  const translations = new JobMemory<Translation>()
  const signings = new JobMemory<Signing>()
  const speeches = new JobMemory<Buffer>(50)
  const signingTexts = new Map<string, string>()

  let keyState: KeyState | null = null
  let keyCheckedAt = 0
  let keyCheck: Promise<KeyState> | null = null

  /** Reuses a good answer; re-checks a bad one at most every 30 seconds. */
  async function getKeyState(): Promise<KeyState> {
    if (keyState && (keyState !== 'unreachable' || Date.now() - keyCheckedAt < KEY_RECHECK_MS)) return keyState
    keyCheck ??= client.checkKey().finally(() => (keyCheck = null))
    keyState = await keyCheck
    keyCheckedAt = Date.now()
    return keyState
  }

  function spend(kind: keyof typeof limits, req: Request) {
    if (!config.apiKey) throw new ApiError(503, 'not_configured', 'The server has no Sign-Speak API key.')
    const allowed = limits[kind].take(req.ip ?? 'unknown')
    if (allowed !== 'ok') throw new ApiError(429, allowed, 'The demo limit is reached.')
  }

  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', config.trustProxy)

  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': CONTENT_SECURITY_POLICY,
      'Permissions-Policy': 'camera=(self), microphone=(self)',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    })
    next()
  })

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    // Other websites must not be able to spend this server's credits from a visitor's browser.
    const site = req.get('sec-fetch-site')
    if (site && site !== 'same-origin' && site !== 'none') {
      throw new ApiError(403, 'cross_site', 'Requests from other sites are not allowed.')
    }
    next()
  })

  app.get('/api/status', async (_req, res) => {
    res.json({
      keyState: await getKeyState(),
      model: config.model,
      maxClipSeconds: config.maxClipSeconds,
      officialApi: config.baseUrl === OFFICIAL_BASE_URL,
    })
  })

  // Recorded video to text

  app.post('/api/translations', express.raw({ type: () => true, limit: MAX_CLIP_BYTES }), async (req, res) => {
    const clipId = req.get('x-clip-id') ?? ''
    if (!UUID.test(clipId)) throw new ApiError(400, 'invalid_clip_id', 'X-Clip-Id must be a UUID.')

    const seconds = Number(req.get('x-clip-seconds'))
    if (!(seconds > 0) || seconds > config.maxClipSeconds + 3) {
      throw new ApiError(413, 'clip_too_long', `Clips can be at most ${config.maxClipSeconds} seconds long.`)
    }

    const clip: unknown = req.body
    const mimeType = Buffer.isBuffer(clip) ? detectVideoType(clip) : null
    if (!Buffer.isBuffer(clip) || !mimeType) {
      throw new ApiError(422, 'unsupported_media', 'The recording is not an MP4 or WebM video.')
    }

    // The same clip arriving twice (double click, retry after a lost connection) joins the first request.
    let job = translations.get(clipId)
    if (!job) {
      spend('clip', req)
      job = client.createTranslation(clip, mimeType, clipId)
      translations.add(clipId, job)
      console.log(`[iris] clip of ${seconds.toFixed(1)}s, ${mimeType}`)
    }
    res.status(202).json(await job)
  })

  app.get('/api/translations/:id', async (req, res) => {
    res.json(await client.getTranslation(jobId(req)))
  })

  app.post('/api/translations/:id/cancel', async (req, res) => {
    res.json(await client.cancelTranslation(jobId(req)))
  })

  // English text to an ASL video

  app.post('/api/signings', express.json({ limit: '8kb' }), async (req, res) => {
    const text = readText(req)
    let job = signings.get(text)
    if (!job) {
      spend('signing', req)
      job = client.createSigning(text, randomUUID())
      signings.add(text, job)
      job.then(({ id }) => signingTexts.set(id, text), () => {})
      console.log(`[avatar] ${text.length} characters`)
    }
    res.status(202).json(await job)
  })

  app.get('/api/signings/:id', async (req, res) => {
    const signing = await client.getSigning(jobId(req))
    // A failed job must not be handed out again for the same text.
    if (signing.status === 'failed') signings.delete(signingTexts.get(signing.id) ?? '')
    res.json(signing)
  })

  app.get('/api/signings/:id/video', async (req, res) => {
    const video = await client.getSigningVideo(jobId(req))
    res.set({ 'Content-Type': 'video/mp4', 'Cache-Control': 'private, max-age=86400' }).send(video)
  })

  // English text to speech, for browsers that have no English voice

  app.post('/api/speech', express.json({ limit: '8kb' }), async (req, res) => {
    const text = readText(req)
    let audio = speeches.get(text)
    if (!audio) {
      spend('speech', req)
      audio = client.createSpeech(text)
      speeches.add(text, audio)
      console.log(`[voice] ${text.length} characters`)
    }
    res.type('audio/mpeg').send(await audio)
  })

  // Live recognition. The server does all signaling, video then flows straight from the browser to Sign-Speak.

  app.post('/api/live', express.json({ limit: '1kb' }), async (req, res) => {
    spend('live', req)
    const body = req.body as { handsFree?: unknown } | undefined
    res.status(201).json(await live.create(body?.handsFree === true))
  })

  app.post('/api/live/:id/offer', express.text({ type: 'application/sdp', limit: '64kb' }), async (req, res) => {
    if (typeof req.body !== 'string' || !req.body.startsWith('v=0')) {
      throw new ApiError(400, 'invalid_sdp', 'Send an SDP offer.')
    }
    res.json({ answer: await live.open(String(req.params.id), req.body) })
  })

  app.post('/api/live/:id/candidates', express.text({ limit: '64kb' }), async (req, res) => {
    if (typeof req.body !== 'string' || !req.body) throw new ApiError(400, 'invalid_sdp', 'Send ICE candidates.')
    await live.addCandidates(String(req.params.id), req.body)
    res.status(204).end()
  })

  // POST, because browsers can only send that while a page is closing.
  app.post('/api/live/:id/end', async (req, res) => {
    await live.end(String(req.params.id))
    res.status(204).end()
  })

  app.use('/api', () => {
    throw new ApiError(404, 'not_found', 'No such API route.')
  })

  if (staticDir && existsSync(join(staticDir, 'index.html'))) {
    app.use('/assets', express.static(join(staticDir, 'assets'), { immutable: true, maxAge: '1y' }))
    app.use(express.static(staticDir))
  }

  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error)
    const known = toKnownError(error)
    if (known.status >= 500) console.error(`[error] ${known.code}: ${known.message} ${known.requestId ?? ''}`)
    res.status(known.status).json(known)
  })

  return app
}

function jobId(req: Request): string {
  const id = String(req.params.id)
  if (!JOB_ID.test(id)) throw new ApiError(400, 'invalid_job_id', 'That is not a job id.')
  return id
}

function readText(req: Request): string {
  const body = req.body as { text?: unknown } | undefined
  const text = typeof body?.text === 'string' ? body.text.trim().replace(/\s+/g, ' ') : ''
  if (!text || text.length > MAX_TEXT_CHARACTERS) {
    throw new ApiError(400, 'invalid_text', `Send 1 to ${MAX_TEXT_CHARACTERS} characters of text.`)
  }
  return text
}

function toKnownError(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (error instanceof Error && 'type' in error) {
    if (error.type === 'entity.too.large') return new ApiError(413, 'clip_too_large', 'The request is too large.')
    if (error.type === 'entity.parse.failed') return new ApiError(400, 'invalid_json', 'The request is not valid JSON.')
  }
  console.error('[error] unexpected', error)
  return new ApiError(500, 'internal_error', 'Something went wrong on the server.')
}
