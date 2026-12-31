import { useCallback, useEffect, useRef, useState } from 'react'
import { cancelTranslation, type Clip } from '../lib/api.ts'
import { sameReading } from '../lib/compare.ts'
import { runTranslation } from '../lib/translationJob.ts'

export interface SecondLook {
  /** The message it belongs to. */
  messageId: string
  result: 'looking' | 'same' | 'different'
  /** What was read in the recording. */
  text: string
}

/**
 * Live video is compressed and read as it arrives. Afterwards IRIS 5 reads the full recording of
 * the same message. When the two readings differ, at least one is wrong, so the signer is asked.
 * It runs in the background and never delays the live text. Failing is not worth a message: the
 * live text is still there.
 */
export function useSecondLook(onSeconds: (seconds: number) => void) {
  const [secondLook, setSecondLook] = useState<SecondLook | null>(null)
  const running = useRef<{ abort: AbortController; jobId: string | null } | null>(null)

  /** Ends a look nobody needs any more, so it doesn't use credits. */
  const stop = useCallback(() => {
    const run = running.current
    running.current = null
    setSecondLook(null)
    if (!run) return
    run.abort.abort()
    if (run.jobId) void cancelTranslation(run.jobId).catch(() => {})
  }, [])

  const look = useCallback(
    async (clip: Clip, messageId: string, firstText: string) => {
      stop()
      const run = { abort: new AbortController(), jobId: null as string | null }
      running.current = run
      setSecondLook({ messageId, result: 'looking', text: '' })
      let found: SecondLook | null = null
      try {
        const job = await runTranslation(clip, {
          signal: run.abort.signal,
          onProgress: ({ id }) => (run.jobId = id),
        })
        onSeconds(job.billedSeconds ?? 0)
        const text = job.text?.trim() ?? ''
        if (text) found = { messageId, result: sameReading(firstText, text) ? 'same' : 'different', text }
      } catch {
        // Nothing to compare with.
      }
      if (running.current !== run) return
      running.current = null
      setSecondLook(found)
    },
    [stop, onSeconds],
  )

  useEffect(() => () => running.current?.abort.abort(), [])

  return { secondLook, look, stop }
}
