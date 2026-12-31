import { useCallback, useEffect, useRef, useState } from 'react'
import { cancelTranslation, RequestError, type Clip } from '../lib/api.ts'
import type { LiveResult } from '../lib/liveConnection.ts'
import { runTranslation } from '../lib/translationJob.ts'

export type TranslationState =
  | { phase: 'idle' }
  | { phase: 'uploading' | 'queued' | 'translating' }
  | { phase: 'done'; messageId: string; text: string; edited: boolean }
  | { phase: 'empty' }
  | { phase: 'canceled' }
  | { phase: 'error'; code: string; requestId: string | null }

export interface Usage {
  translations: number
  seconds: number
}

/** Codes that mean the job itself is over, so trying again needs a new job. */
const FINISHED_JOB_CODES = new Set(['processing_failed', 'job_failed', 'timeout_job', 'unsupported_media', 'internal_error'])

/** The clip is there when a recorded message was translated live, so the recording itself is still unread. */
type OnTranslated = (messageId: string, text: string, clip: Clip | null) => void

export function useTranslation(onTranslated: OnTranslated) {
  const [state, setState] = useState<TranslationState>({ phase: 'idle' })
  const [usage, setUsage] = useState<Usage>({ translations: 0, seconds: 0 })
  const running = useRef<{ abort: AbortController; jobId: string | null } | null>(null)
  const lastClip = useRef<Clip | null>(null)
  const onTranslatedRef = useRef(onTranslated)
  useEffect(() => {
    onTranslatedRef.current = onTranslated
  })

  const addSeconds = useCallback((seconds: number) => {
    setUsage((current) => ({ ...current, seconds: current.seconds + seconds }))
  }, [])

  /** Shows a finished text. An empty one means IRIS 5 recognized no signing. */
  const receive = useCallback(({ id, text }: LiveResult, clip: Clip | null = null) => {
    setUsage((current) => ({ ...current, translations: current.translations + 1 }))
    if (!text) {
      setState({ phase: 'empty' })
      return
    }
    setState({ phase: 'done', messageId: id, text, edited: false })
    onTranslatedRef.current(id, text, clip)
  }, [])

  /** Uses the live text when there is one, otherwise sends the recorded clip. */
  const translate = useCallback(
    async (clip: Clip, live: Promise<LiveResult | null> = Promise.resolve(null)) => {
      if (running.current) return // One request at a time: no accidental duplicates.
      const run = { abort: new AbortController(), jobId: null as string | null }
      const { signal } = run.abort
      running.current = run
      lastClip.current = clip
      setState({ phase: 'translating' })

      try {
        const liveResult = await live
        if (signal.aborted) return
        if (liveResult) {
          receive(liveResult, clip)
          return
        }

        setState({ phase: 'uploading' })
        const job = await runTranslation(clip, {
          signal,
          onProgress: ({ id, status }) => {
            run.jobId = id
            setState({ phase: status === 'queued' ? 'queued' : 'translating' })
          },
        })
        if (job.status === 'canceled') {
          setState({ phase: 'canceled' })
          return
        }
        addSeconds(job.billedSeconds ?? 0)
        receive({ id: job.id, text: job.text?.trim() ?? '' })
      } catch (error) {
        if (signal.aborted) return
        const known = error instanceof RequestError ? error : new RequestError('internal_error', String(error))
        setState({ phase: 'error', code: known.code, requestId: known.requestId })
      } finally {
        if (running.current === run) running.current = null
      }
    },
    [receive, addSeconds],
  )

  /** Tries the last clip again. An unfinished job is resumed, so it isn't billed a second time. */
  const retry = useCallback(() => {
    const clip = lastClip.current
    if (!clip || state.phase !== 'error') return
    void translate(FINISHED_JOB_CODES.has(state.code) ? { ...clip, id: crypto.randomUUID() } : clip)
  }, [state, translate])

  const cancel = useCallback(() => {
    const run = running.current
    if (!run) return
    running.current = null
    run.abort.abort()
    if (run.jobId) void cancelTranslation(run.jobId).catch(() => {})
    setState({ phase: 'canceled' })
  }, [])

  const edit = useCallback((text: string) => {
    setState((current) => (current.phase === 'done' ? { ...current, text, edited: true } : current))
  }, [])

  const clear = useCallback(() => {
    if (!running.current) setState({ phase: 'idle' })
  }, [])

  useEffect(() => () => running.current?.abort.abort(), [])

  const busy = state.phase === 'uploading' || state.phase === 'queued' || state.phase === 'translating'
  return { state, usage, busy, translate, receive, addSeconds, retry, cancel, edit, clear }
}

export type TranslationController = ReturnType<typeof useTranslation>
