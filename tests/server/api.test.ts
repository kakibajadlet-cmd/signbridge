import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, test } from 'node:test'
import { createApp } from '../../server/app.ts'
import { loadConfig } from '../../server/config.ts'
import { startMockSignSpeak, TEST_KEY, type Behavior } from '../mock-sign-speak.ts'

const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(64, 7)])
const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

async function setup(env: NodeJS.ProcessEnv = {}, behavior: Behavior = 'ok') {
  const mock = await startMockSignSpeak()
  mock.behavior = behavior
  const config = loadConfig({ SIGNSPEAK_API_KEY: TEST_KEY, SIGNSPEAK_BASE_URL: mock.url, ...env })
  const server = await new Promise<Server>((resolve) => {
    const listening = createApp(config).listen(0, '127.0.0.1', () => resolve(listening))
  })
  cleanups.push(() => server.close(), mock.close)
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  async function call(path: string, init?: RequestInit) {
    const response = await fetch(url + path, init)
    const text = await response.text()
    assert.ok(!/s8k_(sk|cs)_/.test(text), 'no key or client secret may appear in a response')
    const isJson = response.headers.get('content-type')?.includes('json')
    return { status: response.status, headers: response.headers, body: isJson ? JSON.parse(text) : text }
  }
  const upload = (clipId: string = randomUUID(), clip = MP4, headers: Record<string, string> = {}) =>
    call('/api/translations', {
      method: 'POST',
      body: new Uint8Array(clip),
      headers: { 'Content-Type': 'video/mp4', 'X-Clip-Id': clipId, 'X-Clip-Seconds': '4', ...headers },
    })
  const post = (path: string, body: unknown, type = 'application/json') =>
    call(path, {
      method: 'POST',
      headers: { 'Content-Type': type },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  return { mock, call, post, upload, url }
}

test('uploads a clip, polls the job and returns the real API text', async () => {
  const { mock, call, upload } = await setup()
  const created = await upload()
  assert.equal(created.status, 202)
  assert.equal(created.body.status, 'queued')
  assert.deepEqual(mock.clips[0], { data: MP4, mimeType: 'video/mp4' })

  const path = `/api/translations/${created.body.id}`
  assert.equal((await call(path)).body.status, 'in_progress')
  const done = await call(path)
  assert.equal(done.body.status, 'completed')
  assert.equal(done.body.text, 'Test translation slrtx_mock1.')
  assert.equal(done.body.billedSeconds, 2.5)
})

test('the same clip sent twice at once creates one job', async () => {
  const { mock, upload } = await setup()
  const clipId = randomUUID()
  const [first, second] = await Promise.all([upload(clipId), upload(clipId)])
  assert.equal(first.body.id, second.body.id)
  assert.equal(mock.createAttempts, 1)
})

test('retries when Sign-Speak is overloaded, without creating two jobs', async () => {
  const { mock, upload } = await setup({}, 'flaky_create')
  assert.equal((await upload()).status, 202)
  assert.equal(mock.createAttempts, 2)
  assert.equal(mock.created, 1)
})

test('refuses bad clips before they reach the paid API', async () => {
  const { mock, upload } = await setup()
  assert.equal((await upload(randomUUID(), Buffer.from('this is not a video'))).body.error.code, 'unsupported_media')
  assert.equal((await upload('not-a-uuid')).body.error.code, 'invalid_clip_id')
  assert.equal((await upload(undefined, MP4, { 'X-Clip-Seconds': '500' })).body.error.code, 'clip_too_long')
  assert.equal(mock.createAttempts, 0)
})

test('reports missing credits without retrying', async () => {
  const { mock, upload } = await setup({}, 'no_credits')
  const { status, body } = await upload()
  assert.equal(status, 402)
  assert.equal(body.error.code, 'insufficient_credits')
  assert.equal(mock.createAttempts, 1)
})

test('cancels a running job', async () => {
  const { mock, call, upload } = await setup({}, 'slow')
  const { body } = await upload()
  const canceled = await call(`/api/translations/${body.id}/cancel`, { method: 'POST' })
  assert.equal(canceled.body.status, 'canceled')
  assert.equal(mock.canceled, 1)
})

test('limits how many clips one visitor can translate', async () => {
  const { mock, upload } = await setup({ MAX_CLIPS_PER_HOUR: '2' })
  await upload()
  await upload()
  const third = await upload()
  assert.equal(third.status, 429)
  assert.equal(third.body.error.code, 'visitor_limit')
  assert.equal(mock.created, 2)
})

test('an avatar signs a text once, and its video goes through our server', async () => {
  const { mock, call, post, url } = await setup()
  const first = await post('/api/signings', { text: 'Turn left. ' })
  const second = await post('/api/signings', { text: 'Turn  left.' })
  assert.equal(first.status, 202)
  assert.equal(first.body.id, second.body.id)
  assert.deepEqual(mock.signedTexts, ['Turn left.'])

  await call(`/api/signings/${first.body.id}`)
  assert.equal((await call(`/api/signings/${first.body.id}`)).body.status, 'completed')
  // The mock refuses this download if our key is sent along.
  const video = await fetch(`${url}/api/signings/${first.body.id}/video`)
  assert.equal(video.headers.get('content-type'), 'video/mp4')
  assert.ok((await video.arrayBuffer()).byteLength > 1000)

  assert.equal((await post('/api/signings', { text: ' ' })).body.error.code, 'invalid_text')
  assert.equal((await post('/api/signings', { text: 'a'.repeat(501) })).body.error.code, 'invalid_text')
})

test('speaks a text, and asks Sign-Speak only once for the same one', async () => {
  const { mock, post } = await setup()
  const { status, headers } = await post('/api/speech', { text: 'Hello' })
  await post('/api/speech', { text: 'Hello' })
  assert.equal(status, 200)
  assert.equal(headers.get('content-type'), 'audio/mpeg')
  assert.deepEqual(mock.spokenTexts, ['Hello'])
})

test('opens and ends a live call without showing its secret to the browser', async () => {
  const { mock, post } = await setup()
  const created = await post('/api/live', { handsFree: true })
  assert.equal(created.status, 201)
  assert.deepEqual(Object.keys(created.body).sort(), ['iceServers', 'id'])
  assert.deepEqual(mock.liveSessions[0].slr.sign_activity_detection, { enabled: true, autotrigger: true })

  const path = `/api/live/${created.body.id}`
  assert.equal((await post(`${path}/candidates`, 'a=x', 'text/plain')).body.error.code, 'live_not_open')
  assert.equal((await post(`${path}/offer`, 'hello', 'application/sdp')).body.error.code, 'invalid_sdp')
  assert.match((await post(`${path}/offer`, 'v=0 offer', 'application/sdp')).body.answer, /^v=0/)
  assert.equal((await post(`${path}/offer`, 'v=0 offer', 'application/sdp')).body.error.code, 'live_already_open')
  assert.equal((await post(`${path}/candidates`, 'a=candidate', 'text/plain')).status, 204)
  assert.equal((await post(`${path}/end`, '')).status, 204)
  assert.equal(mock.hungUp, 1)
  assert.equal((await post(`${path}/candidates`, 'a=x', 'text/plain')).body.error.code, 'live_ended')
})

test('blocks requests that other websites trigger', async () => {
  const { mock, upload } = await setup()
  assert.equal((await upload(undefined, MP4, { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal(mock.createAttempts, 0)
})

test('status reports the state of the key', async () => {
  const missing = await setup({ SIGNSPEAK_API_KEY: '' })
  assert.equal((await missing.call('/api/status')).body.keyState, 'missing')
  assert.equal((await missing.upload()).body.error.code, 'not_configured')
  assert.equal((await (await setup({ SIGNSPEAK_API_KEY: 's8k_sk_wrong' })).call('/api/status')).body.keyState, 'invalid')
  assert.equal((await (await setup({ SIGNSPEAK_API_KEY: 's8k_admin_x' })).call('/api/status')).body.keyState, 'wrong_type')
  const valid = await (await setup()).call('/api/status')
  assert.equal(valid.body.keyState, 'valid')
  assert.equal(valid.body.officialApi, false)
})

test('sends security headers and hides unknown routes', async () => {
  const { call } = await setup()
  const { status, headers } = await call('/api/nothing')
  assert.equal(status, 404)
  assert.match(headers.get('content-security-policy') ?? '', /connect-src 'self'/)
  assert.equal(headers.get('x-powered-by'), null)
})
