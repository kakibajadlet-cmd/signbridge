/**
 * Drives the built app in real Chrome. Run "npm run build" first, then "npm run test:e2e".
 *
 * The checks are split into parts that don't depend on each other. Each part is a process with its own
 * browser, server and stand-in for Sign-Speak, and all of them run at the same time.
 * To run only one: "npm run test:e2e -- live".
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright-core'
import { createApp } from '../../server/app.ts'
import { loadConfig } from '../../server/config.ts'
import { startMockSignSpeak, TEST_KEY } from '../mock-sign-speak.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const output = `${root}/test-results`
await mkdir(output, { recursive: true })

const PARTS = ['conversation', 'problems', 'live', 'screens']
const part = process.argv[2]
if (!part) {
  const codes = await Promise.all(
    PARTS.map(
      (name) =>
        new Promise<number>((resolve) => {
          spawn(process.execPath, [fileURLToPath(import.meta.url), name], { stdio: 'inherit' }).on('exit', (code) => resolve(code ?? 1))
        }),
    ),
  )
  const failed = PARTS.filter((_, index) => codes[index] !== 0)
  console.log(failed.length ? `\nFAILED: ${failed.join(', ')}` : '\nAll parts passed. Screenshots: test-results/')
  process.exit(failed.length ? 1 : 0)
}
if (!PARTS.includes(part)) throw new Error(`Unknown part "${part}". Choose from: ${PARTS.join(', ')}`)

const mock = await startMockSignSpeak()
const config = loadConfig({ SIGNSPEAK_API_KEY: TEST_KEY, SIGNSPEAK_BASE_URL: mock.url })
const server = await new Promise<Server>((resolve) => {
  const listening = createApp(config, `${root}/dist`).listen(0, '127.0.0.1', () => resolve(listening))
})
const url = `http://localhost:${(server.address() as AddressInfo).port}`

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})

/**
 * A camera that works the same every time. Chrome's own fake camera vanishes a second after it is opened
 * in about one launch out of five, on any page. The "screens" part still opens that one.
 */
function installSteadyCamera() {
  const camera = { failNext: 0 }
  navigator.mediaDevices.getUserMedia = () => {
    if (camera.failNext > 0) {
      camera.failNext -= 1
      return Promise.reject(new DOMException('Requested device not found', 'NotFoundError'))
    }
    const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 })
    const context = canvas.getContext('2d')!
    const stream = canvas.captureStream(30)
    let frame = 0
    const timer = setInterval(() => {
      if (stream.getVideoTracks()[0].readyState === 'ended') return clearInterval(timer)
      frame += 1
      context.fillStyle = '#9ab'
      context.fillRect(0, 0, 640, 480)
      context.fillStyle = '#246'
      context.fillRect((frame * 7) % 560, 180 + 80 * Math.sin(frame / 9), 80, 80)
    }, 33)
    return Promise.resolve(stream)
  }
  Object.assign(window, { camera })
}

/** Stands in for the browser's online speech service, which headless Chrome can't use. */
function installFakeSpeechRecognition() {
  class FakeRecognition {
    lang = ''
    onstart: (() => void) | null = null
    onresult: ((event: unknown) => void) | null = null
    onerror: ((event: unknown) => void) | null = null
    onend: (() => void) | null = null
    start() {
      setTimeout(() => {
        this.onstart?.()
        this.onresult?.({ results: [[{ transcript: 'Nice to' }], [{ transcript: ' meet you' }]] })
      }, 50)
    }
    stop() {
      setTimeout(() => this.onend?.(), 20)
    }
    abort() {}
  }
  Object.assign(window, { SpeechRecognition: FakeRecognition, webkitSpeechRecognition: FakeRecognition })
}

/**
 * A stand-in for the live call. The page's own code opens it through our server as usual;
 * the test then plays Sign-Speak's side by emitting documented events.
 */
function installFakePeer() {
  const sent: string[] = []
  class FakePeer {
    static channel: { readyState: string; onmessage?: (event: { data: string }) => void }
    connectionState = 'connected'
    localDescription = { sdp: 'v=0 offer' }
    onicecandidate: ((event: { candidate: null }) => void) | null = null
    createDataChannel() {
      FakePeer.channel = { readyState: 'open' }
      return Object.assign(FakePeer.channel, {
        send: (data: string) => sent.push((JSON.parse(data) as { type: string }).type),
      })
    }
    addTransceiver() {}
    addTrack() {}
    getTransceivers() {
      return []
    }
    createOffer() {
      return Promise.resolve({})
    }
    setLocalDescription() {
      this.onicecandidate?.({ candidate: null })
      return Promise.resolve()
    }
    setRemoteDescription() {
      setTimeout(() => emit({ type: 'session.admitted' }), 50)
      return Promise.resolve()
    }
    close() {}
  }
  const emit = (event: object) => FakePeer.channel.onmessage?.({ data: JSON.stringify(event) })
  Object.assign(window, { RTCPeerConnection: FakePeer, live: { emit, sent } })
}

const problems: string[] = []
const requests: string[] = []

async function open(options: { width: number; height: number; before?: (() => void)[] }): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: options.width, height: options.height } })
  // Granting any permission marks the ones left out as denied, and Chrome may then end a running camera.
  const permissions = ['camera', 'microphone', 'clipboard-read', 'clipboard-write']
  await context.grantPermissions(permissions, { origin: url })
  context.setDefaultTimeout(8000)
  const page = await context.newPage()
  // Without WebRTC the app has to fall back to sending the recorded clip.
  await page.addInitScript(() => Object.assign(window, { RTCPeerConnection: undefined }))
  for (const script of options.before ?? []) await page.addInitScript(script)
  page.on('console', (message) => {
    if (['error', 'warning'].includes(message.type())) problems.push(`${message.type()}: ${message.text()}`)
  })
  page.on('pageerror', (error) => problems.push(`exception: ${error.message}`))
  page.on('request', (request) => requests.push(`${request.url()} ${JSON.stringify(request.headers())}`))
  await page.goto(url)
  return page
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function record(page: Page, milliseconds: number) {
  await button(page, 'Start recording').click()
  // Several browsers run at once here, so the encoder can take a few seconds.
  await button(page, 'Stop and translate').waitFor({ timeout: 15_000 })
  await page.waitForTimeout(milliseconds)
  await button(page, 'Stop and translate').click()
}

async function noSidewaysScroll(page: Page, label: string) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert.equal(extra, 0, `${label}: the page scrolls sideways by ${extra}px`)
}

const passed: string[] = []
async function step(name: string, run: () => Promise<void>) {
  await run()
  passed.push(name)
  console.log(`ok  ${name}`)
}

let hasEnglishVoice = false
/** What was said: by the browser's voice, or by Sign-Speak's when the computer has no English one. */
const spokenBy = async (page: Page) =>
  hasEnglishVoice ? page.evaluate(() => (window as unknown as { spoken: string[] }).spoken) : mock.spokenTexts

async function avatarPlays(page: Page, text: string) {
  await page.getByLabel(`An avatar signs in ASL: ${text}`).waitFor()
  await page.waitForFunction(
    (label) => (document.querySelector<HTMLVideoElement>(`video[aria-label="${label}"]`)?.currentTime ?? 0) > 0.2,
    `An avatar signs in ASL: ${text}`,
  )
}

/** Live recognition, with the test playing Sign-Speak's side of the call. */
async function liveFlow() {
  const page = await open({ width: 1366, height: 900, before: [installFakePeer, installSteadyCamera] })
  const emit = (event: object) =>
    page.evaluate((data) => (window as unknown as { live: { emit: (event: object) => void } }).live.emit(data), event)
  const sent = () => page.evaluate(() => (window as unknown as { live: { sent: string[] } }).live.sent)
  // Recordings are answered here, so each check can choose what the second reading says.
  let uploads = 0
  let reading = 'Can you help me?'
  await page.route('**/api/translations', (route) => {
    uploads += 1
    return route.fulfill({
      status: 202,
      json: { id: `slrtx_live${uploads}`, status: 'completed', text: reading, billedSeconds: 1, error: null },
    })
  })
  const sentEvents = (count: number) =>
    // The countdown and the sample message together take about 8 seconds.
    page.waitForFunction((n) => (window as unknown as { live: { sent: string[] } }).live.sent.length === n, count, { timeout: 20_000 })

  await step('live: words appear while signing, and the recording is read again', async () => {
    await button(page, 'Use a sample signer').click()
    await page.getByText('Live translation is ready').waitFor()
    await button(page, 'Start recording').click()
    await page.getByText('Live, while you sign').waitFor()
    await page.waitForFunction(() => (window as unknown as { live: { sent: string[] } }).live.sent.includes('slr.start'))
    await emit({ type: 'slr.transcript.delta', item_id: 'item_1', text: 'Can you help' })
    await page.getByText('Can you help', { exact: true }).waitFor()
    // The sample signer ends the recording by itself.
    await page.waitForFunction(() => (window as unknown as { live: { sent: string[] } }).live.sent.includes('slr.stop'))
    await emit({ type: 'slr.transcript.done', item_id: 'item_1', text: 'Can you help me?' })
    await page.getByRole('log').getByText('Can you help me?').waitFor()
    assert.deepEqual(await sent(), ['slr.start', 'slr.stop'])
    await page.getByText('got the same').waitFor()
    assert.equal(uploads, 1)
  })

  await step('live: an empty final text uses the recording instead, once', async () => {
    reading = 'I found the station.'
    await button(page, 'Start recording').click()
    await sentEvents(4)
    await emit({ type: 'slr.transcript.done', item_id: 'item_3', text: '' })
    await page.getByRole('log').getByText('I found the station.').waitFor()
    assert.equal(uploads, 2)
  })

  await step('live: when the second reading differs, the signer chooses', async () => {
    reading = 'This seat is free.'
    await button(page, 'Start recording').click()
    await sentEvents(6)
    assert.equal(uploads, 2)
    await emit({ type: 'slr.transcript.done', item_id: 'item_4', text: 'This is free.' })
    await page.getByText('got something else').waitFor()
    await page.screenshot({ path: `${output}/second-look.png` })
    await button(page, 'Use this text').click()
    await page.getByText('Corrected by you').waitFor()
    await page.getByRole('log').getByText('This seat is free.').waitFor()
    assert.equal(await page.getByText('got something else').count(), 0)
  })

  await step('one press makes it a question', async () => {
    await button(page, 'It’s a question').click()
    await page.getByRole('log').getByText('This seat is free?').waitFor()
    assert.equal(await button(page, 'It’s a question').count(), 0)
  })

  await step('signing again replaces a message nobody heard', async () => {
    await button(page, 'Sign again').click()
    await page.getByText('Get ready').waitFor()
    assert.equal(await page.getByRole('log').getByText('This seat is free?').count(), 0)
    await button(page, 'Cancel').click()
    await button(page, 'Start recording').waitFor()
  })

  await step('live: hands-free mode works without pressing record', async () => {
    await button(page, 'Close sample').click()
    await button(page, 'Start camera').click()
    await page.getByLabel(/^Hands-free/).check()
    await page.getByText('Watching for signing').waitFor()
    await emit({ type: 'sign_activity_detection.activity', state: 'signing' })
    await page.getByText('You’re signing').waitFor()
    await emit({ type: 'sign_activity_detection.activity', state: 'idle' })
    await emit({ type: 'slr.transcript.done', item_id: 'item_2', text: 'Thank you.' })
    await page.getByRole('log').getByText('Thank you.').waitFor()
  })

  await step('live: a lost call is explained and recording still works', async () => {
    await emit({ type: 'session.ended', reason: 'worker_error' })
    await page.getByText('Hands-free mode ended').waitFor()
    await button(page, 'Start recording').waitFor()
  })
}

/** A whole conversation, in order, in one window. */
async function conversation() {
  const page = await open({ width: 1366, height: 900, before: [installSteadyCamera, installFakeSpeechRecognition] })

  await step('page loads and says it is in test mode', async () => {
    await page.getByRole('heading', { level: 1 }).waitFor()
    await page.getByText('Test mode').waitFor()
    await page.screenshot({ path: `${output}/desktop-start.png` })
  })

  await step('camera starts and shows moving video', async () => {
    await button(page, 'Start camera').click()
    await page.getByText('Camera is on').waitFor()
    await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.3)
  })

  await step('countdown can be canceled without sending anything', async () => {
    await button(page, 'Start recording').click()
    await page.getByText('Get ready').waitFor()
    await button(page, 'Cancel').click()
    await button(page, 'Start recording').waitFor()
    assert.equal(mock.createAttempts, 0)
  })

  await step('a recording under one second is not sent', async () => {
    await record(page, 150)
    await page.getByText('That was under a second').waitFor()
    assert.equal(mock.createAttempts, 0)
  })

  await step('records a clip and shows the API result', async () => {
    await record(page, 2500)
    await page.getByText('Test translation slrtx_mock1.').first().waitFor()
    assert.equal(mock.created, 1)
    const [{ data, mimeType }] = mock.clips
    await writeFile(`${output}/recorded.${mimeType.split('/')[1]}`, data)
    assert.ok(data.length > 10_000, `clip has only ${data.length} bytes`)
  })

  await step('copies the translation', async () => {
    await button(page, 'Copy text').click()
    await button(page, 'Copied').waitFor()
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Test translation slrtx_mock1.')
  })

  await step('plays the translation with an English voice', async () => {
    await page.evaluate(() => {
      const spoken: string[] = []
      const original = speechSynthesis.speak.bind(speechSynthesis)
      Object.assign(window, { spoken })
      speechSynthesis.speak = (utterance) => {
        spoken.push(`${utterance.lang}|${utterance.rate}|${utterance.text}`)
        original(utterance)
      }
    })
    hasEnglishVoice = await page.evaluate(() => speechSynthesis.getVoices().some(({ lang }) => lang.startsWith('en')))
    await button(page, 'Play audio').click()
    await page.waitForTimeout(300)
    assert.ok((await spokenBy(page)).some((entry) => entry.endsWith('Test translation slrtx_mock1.')))
    const voices = await page.evaluate(() => speechSynthesis.getVoices().map(({ name, lang }) => `${name} (${lang})`))
    console.log(`    voices on this computer: ${voices.join(', ') || 'none'}`)
  })

  await step('a wrong translation can be corrected', async () => {
    await button(page, 'Fix text').click()
    await page.getByLabel('Corrected translation').fill('Where is the pharmacy?')
    await button(page, 'Save').click()
    await page.getByText('Corrected by you').waitFor()
    const log = page.getByRole('log')
    await log.getByText('Where is the pharmacy?').waitFor()
    await log.getByText('Corrected', { exact: true }).waitFor()
  })

  await step('the avatar signs the translation back for checking', async () => {
    await button(page, 'Check in ASL').click()
    await avatarPlays(page, 'Where is the pharmacy?')
    await button(page, 'Hide ASL').click()
  })

  await step('typed reply joins the conversation and is spoken', async () => {
    await page.getByLabel('Your reply').fill('Hello! How can I help?')
    await page.keyboard.press('Enter')
    await page.getByRole('log').getByText('Hello! How can I help?').waitFor()
    await page.waitForTimeout(300)
    assert.ok((await spokenBy(page)).some((entry) => entry.endsWith('How can I help?')))
    await avatarPlays(page, 'Hello! How can I help?')
  })

  await step('microphone text joins the conversation', async () => {
    await button(page, 'Speak').click()
    await page.getByText('Nice to meet you').waitFor()
    await button(page, 'Stop and add').click()
    await page.getByRole('log').getByText('Nice to meet you').waitFor()
    const log = page.getByRole('log')
    for (const label of ['Signed', 'Typed', 'Spoken']) await log.getByText(label, { exact: true }).waitFor()
    await page.evaluate(() => scrollTo(0, 0))
    await page.screenshot({ path: `${output}/desktop-conversation.png`, fullPage: true })
  })

  await step('clearing the conversation asks first', async () => {
    await button(page, 'Clear conversation').click()
    await button(page, 'Delete').click()
    await page.getByText('Messages from both people appear here.').waitFor()
  })
}

/** What happens when something goes wrong, and the settings. */
async function problemFlow() {
  const page = await open({ width: 1366, height: 900, before: [installSteadyCamera] })
  await button(page, 'Start camera').click()

  await step('a failed job explains itself and can be retried', async () => {
    mock.behavior = 'job_fails'
    await record(page, 1900)
    await page.getByText('IRIS 5 couldn’t process this video').waitFor()
    mock.behavior = 'ok'
    await button(page, 'Try again').click()
    await page.getByText('Test translation slrtx_mock2.').first().waitFor()
  })

  await step('no signing recognized gets a clear message', async () => {
    mock.behavior = 'empty'
    await record(page, 1900)
    await page.getByText('didn’t recognize any signing').waitFor()
  })

  await step('a slow translation can be canceled', async () => {
    mock.behavior = 'slow'
    await record(page, 1900)
    await page.getByText('IRIS 5 is translating').waitFor()
    await button(page, 'Cancel').click()
    await page.getByText('Canceled.').waitFor()
    await page.waitForTimeout(300)
    assert.equal(mock.canceled, 1)
    mock.behavior = 'ok'
  })

  await step('settings, language and dialogs work from the keyboard', async () => {
    await button(page, 'Settings').click()
    await page.getByLabel('Largest').check()
    await page.getByLabel('High contrast').check()
    await page.screenshot({ path: `${output}/settings.png` })
    await page.keyboard.press('Escape')
    await noSidewaysScroll(page, 'desktop, largest text')
    await page.screenshot({ path: `${output}/desktop-largest-contrast.png` })
    await page.getByLabel('Interface language').selectOption('ru')
    await page.getByRole('heading', { name: 'Разговор' }).waitFor()
    await page.getByLabel('Язык интерфейса').selectOption('en')
    await button(page, 'How it works').click()
    await page.getByRole('dialog').getByText('qualified interpreter').waitFor()
    await page.keyboard.press('Escape')
    await button(page, 'Privacy').click()
    await page.getByRole('dialog').waitFor()
    await page.keyboard.press('Escape')
  })

  await step('a camera that drops out is reopened, and reported when it keeps dropping', async () => {
    const drop = () =>
      page.evaluate(() => {
        const [track] = (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()
        track.dispatchEvent(new Event('ended'))
        return track.id
      })
    const reopened = (id: string) =>
      page.waitForFunction((old) => {
        const stream = document.querySelector('video')?.srcObject as MediaStream | null
        return stream && stream.getVideoTracks()[0].id !== old
      }, id)

    await button(page, 'Start recording').click()
    await page.getByText('Get ready').waitFor()
    // Chrome can need a moment to find the camera again, so the first tries fail.
    await page.evaluate(() => Object.assign((window as unknown as { camera: object }).camera, { failNext: 2 }))
    await reopened(await drop())
    await button(page, 'Stop and translate').waitFor({ timeout: 15_000 }) // The countdown went on.
    await reopened(await drop())
    await page.getByText('The camera dropped out').waitFor()
    await page.getByText('Camera is on').waitFor()

    const lost = page.getByText('Camera disconnected')
    for (let count = 0; count < 4 && !(await lost.isVisible()); count++) {
      await drop()
      await page.getByText(/^Camera (is on|disconnected)$/).waitFor()
      await page.waitForTimeout(300)
    }
    await lost.waitFor()
    await button(page, 'Start camera').click()
    await page.getByText('Camera is on').waitFor()
  })

  await step('a camera whose permission was taken back stays off', async () => {
    await page.evaluate(() => {
      navigator.permissions.query = () => Promise.resolve({ state: 'prompt' } as PermissionStatus)
      performance.now = () => Date.now() // Far past the earlier drops, which would end the camera anyway.
      const [track] = (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()
      track.dispatchEvent(new Event('ended'))
    })
    await page.getByText('Camera disconnected').waitFor()
    await page.waitForTimeout(1000)
    await page.getByText('Camera disconnected').waitFor()
    await button(page, 'Start camera').click()
    await page.getByText('Camera is on').waitFor()
  })

  await step('turning the camera off releases it', async () => {
    await button(page, 'Turn off camera').click()
    await page.getByText('Camera is off').waitFor()
  })
}

/** Screen sizes and missing browser features, with Chrome's own fake camera. */
async function screenChecks() {
  const blockedCheck = step('blocked camera and missing speech recognition are explained', async () => {
    const blocked = await open({
      width: 1366,
      height: 900,
      before: [
        () => {
          Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined })
          navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
        },
      ],
    })
    await button(blocked, 'Start camera').click()
    await blocked.getByText('Camera is blocked').waitFor()
    await blocked.getByText('can’t turn speech into text').waitFor()
    assert.ok(await button(blocked, 'Speak').isDisabled())
    await blocked.close()
  })

  const screens = [
    ['phone', 375, 812],
    ['small-phone', 320, 640],
    ['tablet', 820, 1180],
  ] as const
  const layoutChecks = screens.map(([name, width, height]) =>
    step(`${name} layout fits`, async () => {
      const small = await open({ width, height })
      await button(small, 'Start camera').click()
      await small.getByText('Camera is on').waitFor()
      await small.getByLabel('Your reply').fill('A reply on a small screen')
      await button(small, 'Send').click()
      await noSidewaysScroll(small, name)
      await small.evaluate(() => scrollTo(0, 0))
      await small.waitForTimeout(400)
      await small.screenshot({ path: `${output}/${name}.png`, fullPage: true })
      await small.close()
    }),
  )
  await Promise.all([blockedCheck, ...layoutChecks])
}

try {
  if (part === 'conversation') await conversation()
  if (part === 'problems') await problemFlow()
  if (part === 'live') await liveFlow()
  if (part === 'screens') await screenChecks()

  await step('the API key never reaches the browser', async () => {
    assert.ok(requests.length >= 5)
    const leaked = requests.filter((request) => request.includes(TEST_KEY) || request.includes('authorization'))
    assert.deepEqual(leaked, [])
    const outside = requests.filter((request) => !request.startsWith(url) && !request.startsWith('blob:') && !request.startsWith('data:'))
    assert.deepEqual(outside, [], 'the page must only talk to its own server')
  })

  await step('no console errors or warnings', async () => assert.deepEqual(problems, []))
  console.log(`${part}: ${passed.length} checks passed`)
} catch (error) {
  console.error(error)
  const page = browser.contexts().flatMap((context) => context.pages()).at(-1)
  await page?.screenshot({ path: `${output}/failure-${part}.png` }).catch(() => {})
  if (problems.length) console.error('Browser console:', problems)
  process.exitCode = 1
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
  mock.close()
}
