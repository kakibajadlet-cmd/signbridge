/**
 * Checks the real Sign-Speak connection from the command line.
 *
 *   npm run check:api                  checks the key (free)
 *   npm run check:api -- my-clip.mp4   also translates a video (uses credits)
 */
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { loadConfig } from '../server/config.ts'
import { SignSpeakClient } from '../server/signSpeak.ts'
import { detectVideoType } from '../server/video.ts'

const config = loadConfig()
const client = new SignSpeakClient(config)

const keyState = await client.checkKey()
console.log(`API: ${config.baseUrl}\nModel: ${config.model}\nKey: ${keyState}`)
if (keyState !== 'valid') process.exit(1)

const file = process.argv[2]
if (file) {
  const clip = await readFile(file)
  const mimeType = detectVideoType(clip)
  if (!mimeType) throw new Error('The file is not an MP4 or WebM video.')

  const startedAt = Date.now()
  let job = await client.createTranslation(clip, mimeType, randomUUID())
  while (job.status === 'queued' || job.status === 'in_progress') {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    job = await client.getTranslation(job.id)
  }
  console.log(`Job: ${job.id} ${job.status} after ${((Date.now() - startedAt) / 1000).toFixed(1)} s (${job.model})`)
  console.log(`Billed: ${job.billedSeconds ?? '?'} s`)
  console.log(job.error ? `Error: ${job.error.code} ${job.error.message}` : `Text: ${job.text || '(nothing recognized)'}`)
}
