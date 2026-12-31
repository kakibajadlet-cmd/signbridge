import { LoaderCircle, RotateCcw, Turtle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useStrings } from '../lib/i18n.ts'
import { getSigningVideo } from '../lib/signing.ts'

/** An avatar signs the text in ASL. Plays once, then waits to be replayed, normally or slowly. */
export function SignedVideo({ text }: { text: string }) {
  const t = useStrings()
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const video = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    let current = true
    setUrl(null)
    setFailed(false)
    getSigningVideo(text).then(
      (ready) => current && setUrl(ready),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [text, attempt])

  function play(rate: number) {
    if (!video.current) return
    video.current.playbackRate = rate
    video.current.currentTime = 0
    void video.current.play()
  }

  const control = 'inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 font-semibold hover:underline'
  return (
    <div className="mt-2">
      {/* The avatar's own shape, reserved while it loads so nothing jumps. */}
      <div className="grid aspect-[253/180] w-full place-items-center overflow-hidden rounded-xl border border-line bg-white text-[#161a2e]">
        {url ? (
          <video ref={video} src={url} autoPlay muted playsInline aria-label={t.avatar.label(text)} className="size-full" />
        ) : failed ? (
          <p role="alert" className="px-4 text-center">
            {t.avatar.failed}
          </p>
        ) : (
          <p role="status" className="flex items-center gap-2 px-4">
            <LoaderCircle aria-hidden className="size-6 shrink-0 animate-spin" />
            {t.avatar.loading}
          </p>
        )}
      </div>
      <div className="-ml-2 flex min-h-11 flex-wrap">
        {url && (
          <>
            <button type="button" className={control} onClick={() => play(1)}>
              <RotateCcw aria-hidden className="size-4.5" />
              {t.avatar.replay}
            </button>
            <button type="button" className={control} onClick={() => play(0.6)}>
              <Turtle aria-hidden className="size-5" />
              {t.avatar.slow}
            </button>
          </>
        )}
        {failed && (
          <button type="button" className={control} onClick={() => setAttempt(attempt + 1)}>
            <RotateCcw aria-hidden className="size-4.5" />
            {t.translation.retry}
          </button>
        )}
      </div>
    </div>
  )
}
