import { Check, CircleCheck, CircleHelp, Copy, Eraser, Hand, LoaderCircle, Pencil, RotateCcw, Square, Volume2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { SecondLook } from '../hooks/useSecondLook.ts'
import type { SpeechOutput } from '../hooks/useSpeechSynthesis.ts'
import type { TranslationController } from '../hooks/useTranslation.ts'
import { asQuestion, isQuestion } from '../lib/compare.ts'
import { useStrings } from '../lib/i18n.ts'
import { Button } from './Button.tsx'
import { Notice } from './Notice.tsx'
import { SignedVideo } from './SignedVideo.tsx'

interface Props {
  translation: TranslationController
  speech: SpeechOutput
  /** The person is signing right now. */
  signing: boolean
  /** Words can appear during signing. Otherwise the recording is translated afterwards. */
  live: boolean
  /** Live text while they sign. */
  interim: string
  onPlay: (messageId: string, text: string) => void
  secondLook: SecondLook | null
  onEdit: (messageId: string, text: string) => void
  /** Records the message again. Null when that isn't possible right now. */
  onSignAgain: ((messageId: string, heard: boolean) => void) | null
}

export function TranslationPanel(props: Props) {
  const { translation, speech, signing, live, interim, onPlay, secondLook, onEdit, onSignAgain } = props
  const t = useStrings()
  const { state, usage, busy } = translation
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const [playedId, setPlayedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const messageId = state.phase === 'done' ? state.messageId : null
  const playing = messageId !== null && speech.speakingId === messageId
  const showLive = signing || interim !== ''
  const second = secondLook?.messageId === messageId ? secondLook : null

  // On small screens the panel sits below the camera: bring it into view when there is something to read.
  const panel = useRef<HTMLElement>(null)
  const reading = busy || state.phase === 'done'
  useEffect(() => {
    if (reading) panel.current?.scrollIntoView({ block: 'nearest' })
  }, [reading, messageId, second?.result])

  // A new translation starts with nothing open.
  useEffect(() => {
    setDraft(null)
    setChecking(false)
  }, [messageId])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(null), 2500)
    return () => clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    if (speech.speakingId) setPlayedId(speech.speakingId)
  }, [speech.speakingId])

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied('yes')
    } catch {
      setCopied('no')
    }
  }

  function correct(text: string) {
    if (text && state.phase === 'done' && text !== state.text) {
      speech.stop() // It may still be saying the wrong words.
      translation.edit(text)
      onEdit(state.messageId, text)
    }
    setDraft(null)
  }

  return (
    <section ref={panel} aria-labelledby="translation-title" className="card scroll-my-4 p-4 sm:p-6">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="translation-title" className="text-xl font-bold">
          {t.translation.title}
        </h2>
        <p className="text-muted">{t.translation.subtitle}</p>
      </div>

      {showLive ? (
        <div className="grid min-h-28 content-center">
          <p role="status" className="flex items-center gap-2 font-semibold text-signer">
            <span aria-hidden className="size-3 animate-beat rounded-full bg-record" />
            {live ? t.translation.live : t.translation.notLive}
          </p>
          {/* Changes several times a second, so screen readers wait for the final text instead. */}
          <p lang="en" aria-hidden className="mt-1 min-h-12 text-3xl leading-snug font-semibold break-words text-muted sm:text-4xl">
            {interim}
          </p>
        </div>
      ) : (
        <div aria-live="polite" className="grid min-h-28 content-center">
          {state.phase === 'idle' && <p className="text-lg text-muted">{t.translation.idle}</p>}
          {state.phase === 'canceled' && <p className="text-lg text-muted">{t.translation.canceled}</p>}
          {busy && (
            <p className="flex items-center gap-3 text-lg font-semibold">
              <LoaderCircle aria-hidden className="size-7 shrink-0 animate-spin text-signer" />
              {state.phase === 'uploading' && t.translation.uploading}
              {state.phase === 'queued' && t.translation.queued}
              {state.phase === 'translating' && t.translation.translating}
            </p>
          )}
          {state.phase === 'empty' && <Notice tone="warning">{t.translation.empty}</Notice>}
          {state.phase === 'error' && (
            <Notice tone="error">
              <p>{t.errors[state.code] ?? t.errors.unknown}</p>
              {state.requestId && <p className="text-sm">{t.translation.reference(state.requestId)}</p>}
            </Notice>
          )}
          {state.phase === 'done' && (
            <div className="animate-rise">
              <p className="flex items-center gap-1.5 font-semibold text-good">
                <CircleCheck aria-hidden className="size-5" />
                {state.edited ? t.translation.fixed : t.translation.done}
              </p>
              {draft === null ? (
                <p lang="en" className="mt-1 text-3xl leading-snug font-semibold break-words sm:text-4xl">
                  {state.text}
                </p>
              ) : (
                <textarea
                  autoFocus
                  lang="en"
                  rows={2}
                  maxLength={500}
                  aria-label={t.translation.fixLabel}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setDraft(null)
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault()
                      correct(draft.trim())
                    }
                  }}
                  className="mt-2 block w-full resize-none rounded-xl border border-control bg-surface px-4 py-3 text-2xl font-semibold"
                />
              )}
              {!state.edited && draft === null && <p className="mt-2 text-muted">{t.translation.check}</p>}
              {second && draft === null && second.result !== 'different' && (
                <p className="mt-2 flex items-start gap-2 text-muted">
                  {second.result === 'looking' ? (
                    <LoaderCircle aria-hidden className="mt-0.5 size-5 shrink-0 animate-spin" />
                  ) : (
                    <Check aria-hidden className="mt-0.5 size-5 shrink-0" />
                  )}
                  {second.result === 'looking' ? t.translation.secondLooking : t.translation.secondSame}
                </p>
              )}
              {second?.result === 'different' && draft === null && (
                <div className="mt-3 rounded-2xl border-2 border-signer bg-signer-tint px-4 py-3">
                  <p className="font-semibold text-signer">{t.translation.secondDifferent}</p>
                  <p lang="en" className="mt-1 mb-3 text-2xl leading-snug font-semibold break-words">
                    {second.text}
                  </p>
                  <Button icon={Check} onClick={() => correct(second.text)}>
                    {t.translation.useSecond}
                  </Button>
                </div>
              )}
              {checking && draft === null && (
                <div className="mt-3 max-w-88">
                  <p className="font-semibold">{t.translation.checkTitle}</p>
                  <SignedVideo text={state.text} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!showLive && (
        <div className="mt-4 flex flex-wrap gap-3">
          {busy && (
            <Button icon={X} onClick={translation.cancel}>
              {t.translation.cancel}
            </Button>
          )}
          {state.phase === 'error' && (
            <Button tone="signer" icon={RotateCcw} onClick={translation.retry}>
              {t.translation.retry}
            </Button>
          )}
          {state.phase === 'done' && draft !== null && (
            <>
              <Button tone="signer" icon={Check} disabled={!draft.trim()} onClick={() => correct(draft.trim())}>
                {t.translation.saveFix}
              </Button>
              <Button icon={X} onClick={() => setDraft(null)}>
                {t.translation.cancel}
              </Button>
            </>
          )}
          {state.phase === 'done' && draft === null && (
            <>
              <Button
                tone="signer"
                icon={playing ? Square : Volume2}
                onClick={() => (playing ? speech.stop() : onPlay(state.messageId, state.text))}
                className="grow text-lg sm:grow-0"
              >
                {playing ? t.translation.stop : playedId === state.messageId ? t.translation.replay : t.translation.play}
              </Button>
              <Button icon={Hand} aria-expanded={checking} onClick={() => setChecking(!checking)}>
                {checking ? t.translation.hideCheck : t.translation.checkInAsl}
              </Button>
              <Button icon={Pencil} onClick={() => setDraft(state.text)}>
                {t.translation.fix}
              </Button>
              {!isQuestion(state.text) && (
                <Button icon={CircleHelp} onClick={() => correct(asQuestion(state.text))}>
                  {t.translation.makeQuestion}
                </Button>
              )}
              {onSignAgain && (
                <Button icon={RotateCcw} onClick={() => onSignAgain(state.messageId, playedId === state.messageId)}>
                  {t.translation.signAgain}
                </Button>
              )}
              <Button icon={Copy} onClick={() => void copy(state.text)}>
                <span aria-live="polite">
                  {copied === 'yes' ? t.translation.copied : copied === 'no' ? t.translation.copyFailed : t.translation.copy}
                </span>
              </Button>
            </>
          )}
          {!busy && state.phase !== 'idle' && draft === null && !(state.phase === 'done' && onSignAgain) && (
            <Button icon={Eraser} onClick={translation.clear}>
              {t.translation.clear}
            </Button>
          )}
        </div>
      )}

      {speech.failed && (
        <div className="mt-4">
          <Notice tone="warning">{t.audio.failed}</Notice>
        </div>
      )}
      {usage.translations > 0 && (
        <p className="mt-4 text-sm text-muted">{t.translation.usage(usage.translations, Math.round(usage.seconds))}</p>
      )}
    </section>
  )
}
