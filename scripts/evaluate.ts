/**
 * Round-trip check with the real API: Sign-Speak's avatar signs everyday phrases,
 * then two IRIS 5 models translate the videos back. Uses credits (about 2 minutes of API time).
 *
 *   npm run evaluate
 *
 * The result is written to test-results/evaluation.md for a person to judge. An avatar signs
 * clearly and faces the camera, so expect real recordings to be harder than this.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { loadConfig } from '../server/config.ts'
import { sameReading } from '../src/lib/compare.ts'

const PHRASES = [
  'Hello, nice to meet you.',
  'My name is David. What is your name?',
  'Thank you for your help.',
  'I am Deaf. Can you write that down, please?',
  'Where is the bathroom?',
  'How much does this cost?',
  'I would like a coffee and a sandwich.',
  'I have an appointment at three o’clock.',
  'Can you help me find the train station?',
  'My daughter is sick and has a fever.',
  'I am allergic to peanuts.',
  'Please call my sister.',
  'I do not understand. Please say it again.',
  'What time does the store close?',
  'I lost my phone yesterday.',
  'I need to return this shirt because it is too small.',
  'Is this seat free?',
  'I live in Chicago with my family.',
  'I will come back tomorrow morning.',
  'The food was delicious.',
  'I am looking for a job.',
  'My car is broken.',
  'See you next week. Have a good weekend!',
  'I did not order this.',
]
const AVATARS = ['default-female', 'default-male', 'v2-subject-1', 'v2-subject-2', 'v2-subject-3']
/** The API's default for live calls, and the larger one. */
const MODELS = ['iris.5.glance', 'iris.5.gaze']
const PARALLEL = 6

const config = loadConfig()

interface Job {
  id: string
  status: string
  text?: string | null
  output?: { url: string } | null
  error?: { code: string } | null
  usage?: { input_seconds: number } | null
}

async function call(path: string, body?: unknown): Promise<Job> {
  const response = await fetch(config.baseUrl + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      'Content-Type': 'application/json',
      ...(body ? { 'Idempotency-Key': randomUUID() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw new Error(`${path} answered ${response.status}: ${await response.text()}`)
  return (await response.json()) as Job
}

async function finish(path: string, body: unknown): Promise<Job> {
  let job = await call(path, body)
  const deadline = Date.now() + 120_000
  while (job.status === 'queued' || job.status === 'in_progress') {
    if (Date.now() > deadline) throw new Error(`${job.id} took too long`)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    job = await call(`${path}/${job.id}`)
  }
  if (job.status !== 'completed') throw new Error(`${job.id} ${job.status} ${job.error?.code ?? ''}`)
  return job
}

const rows: { avatar: string; signed: string; first: string; second: string }[] = []
let seconds = 0

async function evaluate(index: number) {
  const signed = PHRASES[index]
  const avatar = AVATARS[index % AVATARS.length]
  let first = ''
  let second = ''
  try {
    const video = await finish('/sign/generations', { model: 'slg.3.md', input: { text: signed }, avatar })
    const clip = Buffer.from(await (await fetch(video.output!.url)).arrayBuffer())
    seconds += video.usage?.input_seconds ?? 0
    ;[first, second] = await Promise.all(
      MODELS.map(async (model) => {
        const input = { data: clip.toString('base64'), mime_type: 'video/mp4' }
        const result = await finish('/sign/translations', { model, input })
        seconds += result.usage?.input_seconds ?? 0
        return result.text?.trim() || '(nothing recognized)'
      }),
    )
  } catch (error) {
    first = `(failed: ${(error as Error).message.slice(0, 120)})`
  }
  rows[index] = { avatar, signed, first, second }
  console.log(`${String(index + 1).padStart(2)}  ${signed}\n    ${first}\n    ${second}`)
}

let next = 0
await Promise.all(
  Array.from({ length: PARALLEL }, async () => {
    while (next < PHRASES.length) await evaluate(next++)
  }),
)

const table = rows
  .map((row) => `| ${row.signed} | ${row.first} | ${sameReading(row.first, row.second) ? 'same' : row.second} | ${row.avatar} |`)
  .join('\n')
await mkdir(new URL('../test-results/', import.meta.url), { recursive: true })
await writeFile(
  new URL('../test-results/evaluation.md', import.meta.url),
  `# Round-trip check

Sign-Speak's avatar signed each phrase, then two IRIS 5 models translated the same video. SignBridge uses ${config.model}. Run on ${new Date().toISOString().slice(0, 10)}, ${Math.round(seconds)} s of API time.

An avatar signs clearly and faces the camera, so this shows that the pipeline works. It doesn't measure accuracy on real signers.

| Signed | ${MODELS.join(' | ')} | Avatar |
| - | - | - | - |
${table}
`,
)
console.log(`\n${Math.round(seconds)} s of API time. Table: test-results/evaluation.md`)
