import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'

/**
 * A stand-in for the Sign-Speak API, used only by the automated tests so they
 * don't spend credits. It follows the request rules, statuses and error format
 * from docs.sign-speak.com. The app itself contains no simulated translations.
 */

export const TEST_KEY = 's8k_sk_test_only_not_a_real_key'
const CLIENT_SECRET = 's8k_cs_test_only'
/** A test pattern, not a person signing. */
const AVATAR_VIDEO = await readFile(new URL('./fixtures/avatar.mp4', import.meta.url))

interface Job {
  id: string
  polls: number
  canceled: boolean
}

export type Behavior = 'ok' | 'empty' | 'job_fails' | 'no_credits' | 'slow' | 'flaky_create'

export async function startMockSignSpeak() {
  const jobs = new Map<string, Job>()
  const jobsByKey = new Map<string, Job>()
  const signings = new Map<string, number>()
  const mock = {
    url: '',
    behavior: 'ok' as Behavior,
    created: 0,
    createAttempts: 0,
    canceled: 0,
    clips: [] as { data: Buffer; mimeType: string }[],
    signedTexts: [] as string[],
    spokenTexts: [] as string[],
    liveSessions: [] as { modalities: string[]; slr: Record<string, unknown> }[],
    hungUp: 0,
    close: () => server.close(),
  }

  function send(res: ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'request-id': 'req_mock' })
    res.end(JSON.stringify(body))
  }
  const fail = (res: ServerResponse, status: number, code: string, message: string) =>
    send(res, status, { error: { type: 'mock', code, message }, request_id: 'req_mock' })

  function view(job: Job) {
    const finishedAfter = mock.behavior === 'slow' ? Infinity : 2
    const base = { id: job.id, object: 'sign.translation', model: 'iris.5.glance-mock', created_at: 1, segments: [] }
    if (job.canceled) return { ...base, status: 'canceled' }
    if (job.polls === 0) return { ...base, status: 'queued', text: null }
    if (job.polls < finishedAfter) return { ...base, status: 'in_progress', text: null }
    if (mock.behavior === 'job_fails') {
      return { ...base, status: 'failed', error: { type: 'api_error', code: 'processing_failed', message: 'mock' } }
    }
    const text = mock.behavior === 'empty' ? '' : `Test translation ${job.id}.`
    return { ...base, status: 'completed', text, confidence: 0.8, usage: { input_seconds: 2.5 } }
  }

  async function read(req: IncomingMessage) {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    return Buffer.concat(chunks).toString()
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (req.url === '/storage/avatar.mp4') {
      if (req.headers.authorization) return fail(res, 400, 'key_leaked', 'Storage must not receive the API key')
      return void res.writeHead(200, { 'Content-Type': 'video/mp4' }).end(AVATAR_VIDEO)
    }
    // Only opening a call and sending its candidates use the client secret.
    const usesClientSecret = /\/realtime\/calls/.test(req.url ?? '') && req.method !== 'DELETE'
    if (req.headers.authorization !== `Bearer ${usesClientSecret ? CLIENT_SECRET : TEST_KEY}`) {
      return fail(res, 401, 'invalid_api_key', 'Bad key')
    }
    const path = (req.url ?? '').replace(/^\/v1/, '')

    if (req.method === 'GET' && path === '/models') return send(res, 200, { object: 'list', data: [] })

    if (req.method === 'POST' && path === '/sign/generations') {
      const { input } = JSON.parse(await read(req)) as { input: { text: string } }
      const id = `slggen_mock${mock.signedTexts.push(input.text)}`
      signings.set(id, 0)
      return send(res, 202, { id, status: 'queued', model: 'slg.3.md' })
    }
    const signingId = /^\/sign\/generations\/([^/]+)$/.exec(path)?.[1]
    if (signingId && signings.has(signingId)) {
      const polls = signings.get(signingId)! + 1
      signings.set(signingId, polls)
      const output = { url: mock.url.replace('/v1', '/storage/avatar.mp4') }
      return send(res, 200, { id: signingId, model: 'slg.3.md', ...(polls < 2 ? { status: 'in_progress' } : { status: 'completed', output }) })
    }

    if (req.method === 'POST' && path === '/audio/speech') {
      mock.spokenTexts.push((JSON.parse(await read(req)) as { input: string }).input)
      return void res.writeHead(200, { 'Content-Type': 'audio/mpeg' }).end(Buffer.alloc(100))
    }

    if (req.method === 'POST' && path === '/realtime/client_secrets') {
      const { session } = JSON.parse(await read(req)) as { session: (typeof mock.liveSessions)[number] }
      if (session.slr.sign_activity_detection && req.headers['sign-speak-beta'] !== 'sign-activity-detection') {
        return fail(res, 403, 'beta_required', 'Missing Sign-Speak-Beta')
      }
      mock.liveSessions.push(session)
      return send(res, 200, { id: 'cs_mock', client_secret: { value: CLIENT_SECRET, expires_at: 1 }, session, ice_servers: [] })
    }
    if (req.method === 'POST' && path === '/realtime/calls') {
      res.writeHead(201, { 'Content-Type': 'application/sdp', Location: '/v1/realtime/calls/call_mock' })
      return void res.end('v=0 answer')
    }
    if (path === '/realtime/calls/call_mock') {
      if (req.method === 'DELETE') mock.hungUp += 1
      return void res.writeHead(204).end()
    }

    if (req.method === 'POST' && path === '/sign/translations') {
      mock.createAttempts += 1
      if (mock.behavior === 'no_credits') return fail(res, 402, 'insufficient_credits', 'No credits left')
      if (mock.behavior === 'flaky_create' && mock.createAttempts === 1) return fail(res, 503, 'overloaded', 'Busy')

      const body = JSON.parse(await read(req)) as Record<string, unknown>
      const unknown = Object.keys(body).filter(
        (key) => !['model', 'input', 'hint', 'response_format', 'metadata'].includes(key),
      )
      const input = body.input as { data?: string; mime_type?: string } | undefined
      if (unknown.length || !body.model || !input?.data || !input.mime_type || Object.keys(input).length !== 2) {
        return fail(res, 400, 'invalid_parameter', `Bad request: ${unknown.join()}`)
      }

      const key = String(req.headers['idempotency-key'] ?? '')
      let job = jobsByKey.get(key)
      if (!job) {
        mock.created += 1
        job = { id: `slrtx_mock${mock.created}`, polls: 0, canceled: false }
        jobs.set(job.id, job)
        if (key) jobsByKey.set(key, job)
        mock.clips.push({ data: Buffer.from(input.data, 'base64'), mimeType: input.mime_type })
      }
      return send(res, 202, view(job))
    }

    const match = /^\/sign\/translations\/([^/]+)(\/cancel)?$/.exec(path)
    const job = match && jobs.get(match[1])
    if (!job) return fail(res, 404, 'not_found', 'No such resource')
    if (match[2] && req.method === 'POST') {
      job.canceled = true
      mock.canceled += 1
    } else {
      job.polls += 1
    }
    return send(res, 200, view(job))
  }

  const server = createServer((req, res) => void handle(req, res))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  mock.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
  return mock
}
