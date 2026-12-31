import { useCallback, useEffect, useRef, useState } from 'react'
import { openLiveConnection, type LiveConnection, type LiveResult } from '../lib/liveConnection.ts'

export type LiveStatus = 'off' | 'connecting' | 'ready' | 'unavailable'

/** An unused session is closed after this long: an account has only two live slots. */
const IDLE_MS = 3 * 60 * 1000
const FINAL_TEXT_TIMEOUT_MS = 12_000

interface Options {
  stream: MediaStream | null
  enabled: boolean
  /** Sign-Speak notices when signing starts and stops, so nobody has to press a button. */
  handsFree: boolean
  onHandsFreeResult: (result: LiveResult) => void
  onHandsFreeLost: () => void
  onUsage: (seconds: number) => void
}

/**
 * Keeps a live recognition session ready while the camera is on. When there is no
 * session (all slots taken, blocked network), begin() returns false and the caller
 * translates the recorded clip instead, so signing always works.
 */
export function useLiveSession(options: Options) {
  const { stream, enabled, handsFree } = options
  const [status, setStatus] = useState<LiveStatus>('off')
  const [interim, setInterim] = useState('')
  const [signing, setSigning] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const connection = useRef<LiveConnection | null>(null)
  const active = useRef(false)
  const abandoned = useRef(0)
  const waiting = useRef<((result: LiveResult | null) => void) | null>(null)
  const lastUsed = useRef(0)
  const callbacks = useRef(options)
  useEffect(() => {
    callbacks.current = options
  })

  const track = stream?.getVideoTracks()[0] ?? null

  useEffect(() => {
    if (!track || !enabled) return
    let billed = 0
    lastUsed.current = Date.now()
    setStatus('connecting')

    const settle = (result: LiveResult | null) => {
      waiting.current?.(result)
      waiting.current = null
    }
    const current = openLiveConnection(track, handsFree, {
      onReady: () => setStatus('ready'),
      onInterim: (text) => {
        lastUsed.current = Date.now()
        if (active.current || handsFree) setInterim(text)
      },
      onFinal: (result) => {
        lastUsed.current = Date.now()
        setInterim('')
        if (abandoned.current > 0) abandoned.current -= 1
        else if (handsFree) callbacks.current.onHandsFreeResult(result)
        // The person recorded on purpose, so an empty result is doubtful: the recorded clip is tried too.
        else settle(result.text ? result : null)
      },
      onActivity: (isSigning) => {
        lastUsed.current = Date.now()
        setSigning(isSigning)
      },
      onUsage: (total) => {
        callbacks.current.onUsage(total - billed)
        billed = total
      },
      onLost: () => {
        connection.current = null
        setStatus('unavailable')
        setInterim('')
        settle(null)
        if (handsFree) callbacks.current.onHandsFreeLost()
      },
    })
    connection.current = current

    const idleCheck = setInterval(() => {
      if (active.current || waiting.current || Date.now() - lastUsed.current < IDLE_MS) return
      current.close()
      connection.current = null
      setStatus('off')
      if (handsFree) callbacks.current.onHandsFreeLost()
    }, 10_000)
    const leave = () => current.close()
    addEventListener('pagehide', leave)

    return () => {
      clearInterval(idleCheck)
      removeEventListener('pagehide', leave)
      current.close()
      connection.current = null
      active.current = false
      abandoned.current = 0
      settle(null)
      setStatus('off')
      setInterim('')
      setSigning(false)
    }
  }, [track, enabled, handsFree, attempt])

  /** Reconnects if the session was closed or lost. The countdown gives it time to get ready. */
  const prepare = useCallback(() => {
    if (!connection.current) setAttempt((count) => count + 1)
  }, [])

  const begin = useCallback((): boolean => {
    lastUsed.current = Date.now()
    setInterim('')
    active.current = connection.current?.start() ?? false
    return active.current
  }, [])

  /** The final text, or null when the live session couldn't deliver one. */
  const finish = useCallback((): Promise<LiveResult | null> => {
    if (!active.current) return Promise.resolve(null)
    active.current = false
    if (!connection.current?.stop()) return Promise.resolve(null)
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        waiting.current = null
        abandoned.current += 1 // It may still arrive, long after the recorded clip took over.
        resolve(null)
      }, FINAL_TEXT_TIMEOUT_MS)
      waiting.current = (result) => {
        clearTimeout(timer)
        resolve(result)
      }
    })
  }, [])

  /** Ends recognition and ignores its result. */
  const abandon = useCallback(() => {
    if (!active.current) return
    active.current = false
    setInterim('')
    if (connection.current?.stop()) abandoned.current += 1
  }, [])

  return { status, interim, signing, prepare, begin, finish, abandon }
}

export type LiveSession = ReturnType<typeof useLiveSession>
