import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Clip } from '../lib/api.ts'
import { measureBrightness, TOO_DARK } from '../lib/brightness.ts'

export type RecorderPhase = 'idle' | 'countdown' | 'recording'
export type RecorderProblem = 'too_short' | 'too_dark' | 'failed' | 'interrupted'

const COUNTDOWN_SECONDS = 3
const MIN_CLIP_SECONDS = 1

// H.264 in MP4 is the most widely accepted format; WebM covers browsers that can't record MP4.
// avc3 allows the encoder to change its parameters mid-recording, which Chrome sometimes does.
const FORMATS = [
  'video/mp4;codecs=avc3.42E01E',
  'video/mp4;codecs=avc1.42E01E',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/mp4',
  'video/webm',
]

export const canRecord = () => typeof MediaRecorder !== 'undefined'

interface Options {
  stream: MediaStream | null
  videoRef: RefObject<HTMLVideoElement | null>
  maxSeconds: number
  /** The countdown is over and the person signs now. */
  onStart: () => void
  onClip: (clip: Clip) => void
  /** The recording ended without a usable clip. */
  onDiscard: () => void
}

export function useRecorder(options: Options) {
  const { stream, videoRef, maxSeconds } = options
  // The recorder needs up to a second to start. "Recording" is shown only once it really records,
  // so the first signs aren't lost.
  const [phase, setPhase] = useState<RecorderPhase | 'starting'>('idle')
  const armed = phase === 'starting' || phase === 'recording'
  const [countdown, setCountdown] = useState(COUNTDOWN_SECONDS)
  const [elapsed, setElapsed] = useState(0)
  const [problem, setProblem] = useState<RecorderProblem | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const started = useRef(false)
  const keep = useRef(false)
  /** The recording was ended by us. Otherwise the camera dropped out. */
  const asked = useRef(false)
  const callbacks = useRef(options)
  useEffect(() => {
    callbacks.current = options
  })

  const start = useCallback(() => {
    if (!stream || recorder.current) return
    setProblem(null)
    setElapsed(0)
    setCountdown(COUNTDOWN_SECONDS)
    setPhase('countdown')
  }, [stream])

  /** Ends the recording and hands the clip over. During the countdown it just cancels. */
  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') {
      asked.current = true
      keep.current = started.current
      recorder.current.stop()
    } else {
      setPhase('idle')
    }
  }, [])

  // Countdown: time to step back from the camera and raise your hands.
  useEffect(() => {
    if (phase !== 'countdown') return
    const timer = setTimeout(() => {
      if (countdown > 1) setCountdown(countdown - 1)
      else setPhase('starting')
    }, 1000)
    return () => clearTimeout(timer)
  }, [phase, countdown])

  useEffect(() => {
    // While the camera reconnects, its old picture has ended. The new one starts the recording.
    if (!armed || stream?.getVideoTracks()[0]?.readyState !== 'live') return
    const chunks: Blob[] = []
    let active: MediaRecorder
    let startedAt = 0
    let brightest: number | null = null
    keep.current = false
    asked.current = false
    started.current = false

    try {
      active = new MediaRecorder(stream, {
        mimeType: FORMATS.find((format) => MediaRecorder.isTypeSupported(format)),
        videoBitsPerSecond: 1_800_000,
      })
      active.ondataavailable = ({ data }) => data.size && chunks.push(data)
      active.onstart = () => {
        startedAt = performance.now()
        started.current = true
        setPhase('recording')
        callbacks.current.onStart()
      }
      active.onerror = () => {
        keep.current = false
        asked.current = true
        setProblem('failed')
      }
      active.onstop = () => {
        recorder.current = null
        const seconds = startedAt ? (performance.now() - startedAt) / 1000 : 0
        // These clips could not be translated, so they are stopped here instead of costing credits.
        let refused: RecorderProblem | null = null
        if (seconds < MIN_CLIP_SECONDS) refused = 'too_short'
        else if (brightest !== null && brightest < TOO_DARK) refused = 'too_dark'
        else if (!chunks.length) refused = 'failed'

        if (keep.current && !refused) {
          const type = active.mimeType.split(';')[0]
          callbacks.current.onClip({ id: crypto.randomUUID(), blob: new Blob(chunks, { type }), seconds })
        } else {
          if (keep.current) setProblem(refused)
          else if (!asked.current) setProblem('interrupted')
          callbacks.current.onDiscard()
        }
        setPhase('idle')
      }
      active.start()
      recorder.current = active
    } catch {
      setProblem('failed')
      setPhase('idle')
      return
    }

    const timer = setInterval(() => {
      if (!startedAt) return
      const seconds = (performance.now() - startedAt) / 1000
      setElapsed(Math.min(seconds, maxSeconds))
      const brightness = videoRef.current && measureBrightness(videoRef.current)
      if (brightness !== null) brightest = Math.max(brightest ?? 0, brightness)
      if (seconds >= maxSeconds && active.state === 'recording') {
        asked.current = true
        keep.current = true
        active.stop()
      }
    }, 200)

    return () => {
      clearInterval(timer)
      // Still recording here means the camera was switched off: drop the clip.
      if (active.state === 'recording') {
        asked.current = true
        active.stop()
      }
    }
  }, [armed, stream, maxSeconds, videoRef])

  // Losing the camera ends a countdown or recording.
  useEffect(() => {
    if (!stream) setPhase('idle')
  }, [stream])

  const visiblePhase: RecorderPhase = phase === 'starting' ? 'countdown' : phase
  return { phase: visiblePhase, countdown, elapsed, problem, start, stop }
}

export type Recorder = ReturnType<typeof useRecorder>
