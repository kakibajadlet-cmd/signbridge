import { useCallback, useEffect, useRef, useState } from 'react'
import { openSampleSigner, type SampleSigner } from '../lib/sampleSigner.ts'

export type CameraStatus = 'off' | 'starting' | 'on' | 'reconnecting' | 'blocked' | 'missing' | 'busy' | 'unsupported' | 'lost'

/** A camera that keeps dropping out this often is treated as gone. */
const MAX_DROPS = 3
const DROPS_WITHIN_MS = 10_000
const RECONNECT_TRIES = 6
const RECONNECT_PAUSE_MS = 600

function statusFromError(error: unknown): CameraStatus {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'blocked'
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'missing'
  return 'busy'
}

/** A person who took the camera permission back must not have the camera switched on again. */
async function stillAllowed() {
  try {
    return (await navigator.permissions.query({ name: 'camera' as PermissionName })).state === 'granted'
  } catch {
    return false
  }
}

export function useCamera() {
  const [status, setStatus] = useState<CameraStatus>('off')
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [cameraId, setCameraId] = useState('')
  const [isSample, setIsSample] = useState(false)
  const current = useRef<MediaStream | null>(null)
  const sample = useRef<SampleSigner | null>(null)
  const attempt = useRef(0)
  const drops = useRef<number[]>([])

  const release = useCallback(() => {
    attempt.current += 1
    current.current?.getTracks().forEach((track) => track.stop())
    current.current = null
    sample.current?.stop()
    sample.current = null
    setStream(null)
    setIsSample(false)
  }, [])

  const stop = useCallback(() => {
    release()
    setStatus('off')
  }, [release])

  const start = useCallback(
    /** triesLeft is set when a camera that dropped out is opened again. */
    async function open(deviceId?: string, triesLeft?: number): Promise<void> {
      const reconnecting = triesLeft !== undefined
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('unsupported')
        return
      }
      if (reconnecting) {
        // The old picture stays until the new one is there, so a running countdown isn't interrupted.
        attempt.current += 1
        current.current?.getTracks().forEach((track) => track.stop())
        setStatus('reconnecting')
      } else {
        release()
        setStatus('starting')
      }
      const thisAttempt = attempt.current
      try {
        if (reconnecting && !(await stillAllowed())) {
          if (attempt.current !== thisAttempt) return
          release()
          setStatus('lost')
          return
        }
        // Sign-Speak recommends about 640x480: recognition is much faster and accuracy holds up.
        const next = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            frameRate: { ideal: 30 },
            ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
          },
        })
        if (attempt.current !== thisAttempt) {
          next.getTracks().forEach((track) => track.stop())
          return
        }
        const [track] = next.getVideoTracks()
        track.addEventListener('ended', () => {
          if (current.current !== next) return
          // Chrome sometimes ends a camera that is still connected, so it is opened again.
          const now = performance.now()
          drops.current = [...drops.current.filter((at) => now - at < DROPS_WITHIN_MS), now]
          if (drops.current.length <= MAX_DROPS) {
            void open(track.getSettings().deviceId, RECONNECT_TRIES)
          } else {
            release()
            setStatus('lost')
          }
        })
        current.current = next
        setStream(next)
        setCameraId(track.getSettings().deviceId ?? '')
        setStatus('on')
        const devices = await navigator.mediaDevices.enumerateDevices()
        setCameras(devices.filter(({ kind, deviceId: id }) => kind === 'videoinput' && id))
      } catch (error) {
        if (attempt.current !== thisAttempt) return
        if (triesLeft) {
          // The browser can need a moment to find the camera again.
          await new Promise((resolve) => setTimeout(resolve, RECONNECT_PAUSE_MS))
          if (attempt.current === thisAttempt) void open(deviceId, triesLeft - 1)
          return
        }
        release()
        setStatus(reconnecting ? 'lost' : statusFromError(error))
      }
    },
    [release],
  )

  /** Uses a recorded signer instead of the camera. */
  const startSample = useCallback(async () => {
    release()
    const thisAttempt = attempt.current
    setStatus('starting')
    try {
      const signer = await openSampleSigner()
      if (attempt.current !== thisAttempt) {
        signer.stop()
        return
      }
      sample.current = signer
      current.current = signer.stream
      setIsSample(true)
      setStream(signer.stream)
      setStatus('on')
    } catch {
      if (attempt.current === thisAttempt) setStatus('busy')
    }
  }, [release])

  /** Makes the sample sign its message. Resolves when it is over, or right away for a real camera. */
  const playSample = useCallback(async () => {
    const signer = sample.current
    await signer?.play()
    return signer !== null && sample.current === signer
  }, [])

  useEffect(() => release, [release])

  const restSample = useCallback(() => sample.current?.rest(), [])

  return { status, stream, isSample, cameras, cameraId, start, startSample, playSample, restSample, stop }
}

export type Camera = ReturnType<typeof useCamera>
