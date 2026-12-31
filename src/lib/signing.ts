/** English text to a video of Sign-Speak's avatar signing it. */
import { request, RequestError } from './api.ts'

interface SigningJob {
  id: string
  status: 'queued' | 'in_progress' | 'completed' | 'failed' | 'canceled'
  error: { code: string } | null
}

const GIVE_UP_AFTER_MS = 90_000

/** Finished videos by text: watching one again is instant and costs nothing. */
const videos = new Map<string, Promise<string>>()

/** Resolves to a local address of the video. */
export function getSigningVideo(text: string): Promise<string> {
  let video = videos.get(text)
  if (!video) {
    video = create(text)
    videos.set(text, video)
    video.catch(() => videos.delete(text))
  }
  return video
}

async function create(text: string): Promise<string> {
  let job = await request<SigningJob>('/api/signings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  })
  const deadline = Date.now() + GIVE_UP_AFTER_MS
  while (job.status === 'queued' || job.status === 'in_progress') {
    if (Date.now() > deadline) throw new RequestError('timeout_job', 'The avatar took too long.')
    await new Promise((resolve) => setTimeout(resolve, 900))
    job = await request<SigningJob>(`/api/signings/${encodeURIComponent(job.id)}`)
  }
  if (job.status !== 'completed') throw new RequestError(job.error?.code ?? 'job_failed', 'The avatar failed.')

  const response = await fetch(`/api/signings/${encodeURIComponent(job.id)}/video`)
  if (!response.ok) throw new RequestError('job_failed', 'The avatar video could not be downloaded.')
  return URL.createObjectURL(await response.blob())
}
