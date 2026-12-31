import { cancelTranslation, createTranslation, getTranslation, RequestError, type Clip, type TranslationJob } from './api.ts'

const GIVE_UP_AFTER_MS = 180_000
const TOLERATED_POLL_FAILURES = 4

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })
}

interface Options {
  signal: AbortSignal
  /** Called with every state of the job while it runs. */
  onProgress?: (job: TranslationJob) => void
}

/** Sends a clip and waits until its job is completed or canceled. Throws when it fails. */
export async function runTranslation(clip: Clip, { signal, onProgress }: Options): Promise<TranslationJob> {
  let job = await createTranslation(clip, signal)
  const deadline = Date.now() + GIVE_UP_AFTER_MS
  let delay = 800
  let failures = 0

  while (job.status === 'queued' || job.status === 'in_progress') {
    onProgress?.(job)
    if (Date.now() > deadline) {
      void cancelTranslation(job.id).catch(() => {})
      throw new RequestError('timeout_job', 'The translation took too long.')
    }
    await sleep(delay, signal)
    delay = Math.min(delay * 1.25, 3000)
    try {
      job = await getTranslation(job.id, signal)
      failures = 0
    } catch (error) {
      // A dropped connection while waiting doesn't lose the job, so keep asking for a while.
      failures += 1
      if (signal.aborted || failures > TOLERATED_POLL_FAILURES) throw error
    }
  }

  if (job.status === 'failed') throw new RequestError(job.error?.code ?? 'job_failed', job.error?.message ?? '')
  return job
}
