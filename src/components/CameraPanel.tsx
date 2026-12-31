import { Camera as CameraIcon, CameraOff, Circle, Clapperboard, Square, Video, X, Zap } from 'lucide-react'
import { useEffect, useRef, type RefObject } from 'react'
import type { Camera } from '../hooks/useCamera.ts'
import type { LiveSession } from '../hooks/useLiveSession.ts'
import { canRecord, type Recorder } from '../hooks/useRecorder.ts'
import { useStrings } from '../lib/i18n.ts'
import { Button } from './Button.tsx'
import { Notice } from './Notice.tsx'

interface Props {
  camera: Camera
  recorder: Recorder
  live: LiveSession
  videoRef: RefObject<HTMLVideoElement | null>
  maxSeconds: number
  /** The server has a working key. */
  canTranslate: boolean
  /** A translation is running. */
  busy: boolean
  handsFree: boolean
  handsFreeLost: boolean
  onSample: () => void
  onHandsFree: (handsFree: boolean) => void
}

const FAILED = ['blocked', 'missing', 'busy', 'unsupported', 'lost']

export function CameraPanel(props: Props) {
  const { camera, recorder, live, videoRef, maxSeconds, canTranslate, busy, handsFree, handsFreeLost, onSample, onHandsFree } = props
  const t = useStrings()
  const { status, stream } = camera
  const { phase, countdown, elapsed, problem } = recorder
  const failed = FAILED.includes(status)
  const capturing = phase !== 'idle'
  const outlined = phase === 'recording' || (handsFree && live.signing)

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = stream
  }, [stream, videoRef])

  // "Sign again" is pressed further down the page.
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (capturing) panel.current?.scrollIntoView({ block: 'nearest' })
  }, [capturing])

  return (
    <section ref={panel} aria-labelledby="camera-title" className="card scroll-my-4 p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="camera-title" className="text-xl font-bold">
            {t.camera.title}
          </h2>
          <p className="text-muted">{t.camera.who}</p>
        </div>
        <p role="status" className="flex items-center gap-2 font-semibold">
          <span
            aria-hidden
            className={`size-3 rounded-full ${status === 'on' ? 'bg-good' : failed ? 'bg-record' : 'bg-control'}`}
          />
          {camera.isSample ? t.camera.sampleOn : t.camera.status[status]}
        </p>
      </div>

      <div
        className={`relative aspect-[4/3] max-h-[56dvh] min-h-60 w-full overflow-hidden rounded-2xl bg-[#10142a] ring-offset-2 ring-offset-surface ${outlined ? 'ring-4 ring-record' : ''}`}
      >
        {/* Mirrored like a real mirror. The video that is sent is not flipped. */}
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          aria-label={t.camera.preview}
          className={`size-full object-contain ${camera.isSample ? '' : '-scale-x-100'} ${stream ? '' : 'invisible'}`}
        />

        {!stream && (
          <div className="absolute inset-0 grid place-content-center justify-items-center gap-3 overflow-y-auto p-6 text-center text-white">
            {failed ? <CameraOff aria-hidden className="size-12" /> : <CameraIcon aria-hidden className="size-12" />}
            {status !== 'on' && <p className="max-w-md text-lg">{t.camera.help[status]}</p>}
          </div>
        )}

        {phase === 'countdown' && (
          <div role="status" className="absolute inset-0 grid place-content-center bg-black/45 text-center text-white">
            <p className="text-2xl font-semibold">{t.camera.getReady}</p>
            <p className="text-8xl leading-tight font-bold tabular-nums">{countdown}</p>
          </div>
        )}

        {phase === 'recording' && (
          <>
            <p className="absolute top-3 left-3 flex items-center gap-2 rounded-full bg-record px-4 py-1.5 font-semibold text-white">
              <span aria-hidden className="size-3 animate-beat rounded-full bg-white" />
              <span role="status">{t.camera.recording}</span>
              <span className="tabular-nums">{t.camera.timeLeft(Math.ceil(maxSeconds - elapsed))}</span>
            </p>
            <div aria-hidden className="absolute inset-x-0 bottom-0 h-2 bg-white/30">
              <div
                className="h-full origin-left bg-record transition-transform duration-200 ease-linear"
                style={{ transform: `scaleX(${elapsed / maxSeconds})` }}
              />
            </div>
          </>
        )}

        {handsFree && stream && (
          <p
            role="status"
            className={`absolute top-3 left-3 rounded-full px-4 py-1.5 font-semibold text-white ${live.signing ? 'bg-record' : 'bg-[#161a2e]'}`}
          >
            {live.status !== 'ready' ? t.camera.liveConnecting : live.signing ? t.camera.seesSigning : t.camera.watching}
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {!stream ? (
          <>
            <Button
              tone="signer"
              icon={Video}
              disabled={status === 'starting'}
              onClick={() => void camera.start()}
              className="grow text-lg sm:grow-0"
            >
              {status === 'starting' ? t.camera.starting : t.camera.start}
            </Button>
            {canTranslate && (
              <Button icon={Clapperboard} disabled={status === 'starting'} onClick={onSample}>
                {t.camera.sample}
              </Button>
            )}
          </>
        ) : (
          <>
            {/* One element for start and stop, so keyboard focus never gets lost. */}
            {!handsFree && (
              <Button
                tone={capturing ? 'record' : 'signer'}
                icon={phase === 'idle' ? Circle : phase === 'countdown' ? X : Square}
                disabled={!capturing && (!canTranslate || busy || !canRecord())}
                onClick={() => {
                  if (capturing) {
                    recorder.stop()
                  } else {
                    live.prepare()
                    recorder.start()
                  }
                }}
                className="grow text-lg sm:grow-0"
              >
                {phase === 'idle' && t.camera.record}
                {phase === 'countdown' && t.camera.cancelCountdown}
                {phase === 'recording' && t.camera.stopRecording}
              </Button>
            )}
            <Button icon={CameraOff} onClick={camera.stop}>
              {camera.isSample ? t.camera.stopSample : t.camera.stop}
            </Button>
            {!camera.isSample && camera.cameras.length > 1 && (
              <select
                aria-label={t.camera.choose}
                value={camera.cameraId}
                disabled={capturing}
                onChange={(event) => void camera.start(event.target.value)}
                className="min-h-12 max-w-full min-w-0 rounded-xl border border-control bg-surface px-3"
              >
                {camera.cameras.map((device, index) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label || `${t.camera.unnamed} ${index + 1}`}
                  </option>
                ))}
              </select>
            )}
          </>
        )}
      </div>

      {stream && canTranslate && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6">
          {!camera.isSample && (
            <label className="flex min-h-11 items-center gap-2.5">
              <input
                type="checkbox"
                checked={handsFree}
                disabled={capturing || busy}
                onChange={(event) => onHandsFree(event.target.checked)}
                className="size-5 accent-signer"
              />
              {t.camera.handsFree}
            </label>
          )}
          {!handsFree && live.status === 'ready' && (
            <p className="flex items-center gap-1.5 text-muted">
              <Zap aria-hidden className="size-4.5" />
              {t.camera.liveReady}
            </p>
          )}
        </div>
      )}

      <p className="mt-2 text-muted">
        {camera.isSample
          ? t.camera.sampleHint
          : handsFree
            ? t.camera.handsFreeHint
            : stream
              ? `${t.camera.framing} ${t.camera.limit(maxSeconds)}`
              : t.camera.sampleOffer}
      </p>

      {(problem || handsFreeLost || (stream && !canRecord())) && (
        <div className="mt-4">
          <Notice tone={problem || !handsFreeLost ? 'error' : 'warning'}>
            {problem ? t.camera.problems[problem] : handsFreeLost ? t.camera.handsFreeLost : t.camera.problems.noRecorder}
          </Notice>
        </div>
      )}
    </section>
  )
}
