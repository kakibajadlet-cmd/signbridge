import { MessagesSquare, Mic, MicOff, Send, Square, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Microphone } from '../hooks/useSpeechRecognition.ts'
import { sameLanguage, type SpeechOutput } from '../hooks/useSpeechSynthesis.ts'
import type { Message } from '../lib/conversation.ts'
import { useStrings } from '../lib/i18n.ts'
import { PARTNER_LANGUAGES, type Settings } from '../lib/settings.ts'
import { Button } from './Button.tsx'
import { MessageItem } from './MessageItem.tsx'
import { Notice } from './Notice.tsx'

interface Props {
  messages: Message[]
  settings: Settings
  onSettings: (patch: Partial<Settings>) => void
  /** The server can make ASL videos. */
  canSign: boolean
  speech: SpeechOutput
  microphone: Microphone
  onPlay: (message: Message) => void
  onSend: (text: string) => void
  onStartMicrophone: () => void
  onClear: () => void
}

export function ConversationPanel(props: Props) {
  const { messages, settings, onSettings, canSign, speech, microphone, onPlay, onSend, onStartMicrophone, onClear } = props
  const t = useStrings()
  const [draft, setDraft] = useState('')
  const [confirming, setConfirming] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const signable = sameLanguage(settings.partnerLanguage, 'en')
  const micActive = microphone.listening || microphone.starting

  // Scrolls the list only, never the page, so the camera stays where it is.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [messages.length, microphone.transcript])

  function submit(event: FormEvent) {
    event.preventDefault()
    const text = draft.trim()
    if (!text) return
    onSend(text)
    setDraft('')
  }

  return (
    <section
      aria-labelledby="conversation-title"
      // Fills the window, but never gets shorter than its content needs. When it is taller than
      // the window (large text, small screen), it sticks by its bottom edge so the reply box stays in view.
      className="card flex min-h-[34rem] flex-col lg:sticky lg:top-[min(1rem,calc(100dvh-45rem))] lg:h-[max(calc(100dvh-2rem),44rem)]"
    >
      <div className="flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 sm:px-6">
        <h2 id="conversation-title" className="text-xl font-bold">
          {t.conversation.title}
        </h2>
        {messages.length > 0 &&
          (confirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <span>{t.conversation.clearConfirm}</span>
              <Button
                tone="record"
                className="min-h-11 px-4"
                onClick={() => {
                  onClear()
                  setConfirming(false)
                }}
              >
                {t.conversation.clearYes}
              </Button>
              <Button className="min-h-11 px-4" autoFocus onClick={() => setConfirming(false)}>
                {t.conversation.clearNo}
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 font-semibold text-muted hover:text-ink"
            >
              <Trash2 aria-hidden className="size-5" />
              {t.conversation.clear}
            </button>
          ))}
      </div>

      <div
        ref={list}
        role="log"
        aria-label={t.conversation.log}
        tabIndex={0}
        className="min-h-48 grow overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 max-lg:max-h-[28rem]"
      >
        {messages.length === 0 && !micActive ? (
          <div className="grid h-full content-center justify-items-center gap-1 py-8 text-center text-muted">
            <MessagesSquare aria-hidden className="mb-2 size-10" />
            <p className="text-lg font-semibold text-ink">{t.conversation.empty}</p>
            <p>{t.conversation.emptyHint}</p>
          </div>
        ) : (
          <ul className="space-y-4">
            {messages.map((message) => (
              <MessageItem
                key={message.id}
                message={message}
                uiLanguage={settings.uiLanguage}
                speaking={speech.speakingId === message.id}
                canSpeak={speech.canSpeak(message.lang)}
                canSign={canSign}
                signAutomatically={settings.signReplies}
                onPlay={() => onPlay(message)}
                onStop={speech.stop}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="shrink-0 space-y-3 rounded-b-3xl border-t border-line px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="font-semibold text-partner">{t.conversation.who}</p>
          <p role="status" className="flex items-center gap-2 text-muted">
            {microphone.listening ? (
              <Mic aria-hidden className="size-5 text-record" />
            ) : (
              <MicOff aria-hidden className="size-5" />
            )}
            {microphone.listening ? t.mic.on : microphone.problem === 'blocked' ? t.mic.blocked : t.mic.off}
          </p>
        </div>

        {micActive && (
          <div className="rounded-2xl border-2 border-partner bg-partner-tint px-4 py-3">
            <p className="flex items-center gap-2 font-semibold text-partner">
              <span aria-hidden className="size-3 animate-beat rounded-full bg-record" />
              {microphone.listening ? t.mic.listening : t.mic.starting}
            </p>
            {microphone.transcript && (
              <p lang={settings.partnerLanguage} className="mt-1 max-h-40 overflow-y-auto text-xl">
                {microphone.transcript}
              </p>
            )}
          </div>
        )}
        {microphone.problem && !micActive && <Notice tone="error">{t.mic.problems[microphone.problem]}</Notice>}
        {!microphone.supported && <Notice tone="warning">{t.mic.unsupported}</Notice>}

        <form onSubmit={submit} className="space-y-3">
          <label htmlFor="reply" className="sr-only">
            {t.conversation.inputLabel}
          </label>
          <textarea
            id="reply"
            rows={2}
            maxLength={500}
            value={draft}
            lang={settings.partnerLanguage}
            placeholder={t.conversation.placeholder}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event)
            }}
            className="block w-full resize-none rounded-xl border border-control bg-surface px-4 py-3 text-lg placeholder:text-muted"
          />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" tone="partner" icon={Send} disabled={!draft.trim()} className="grow">
              {t.conversation.send}
            </Button>
            <Button
              tone={micActive ? 'record' : 'outline'}
              icon={micActive ? Square : Mic}
              disabled={!microphone.supported}
              onClick={micActive ? microphone.stop : onStartMicrophone}
              className="grow"
            >
              {micActive ? t.mic.stop : t.mic.start}
            </Button>
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <div>
            <label className="flex min-h-11 items-center gap-2.5">
              <input
                type="checkbox"
                checked={settings.signReplies && signable}
                disabled={!signable}
                onChange={(event) => onSettings({ signReplies: event.target.checked })}
                className="size-5 accent-partner"
              />
              {signable ? t.conversation.signReplies : t.conversation.englishOnly}
            </label>
            <label className="flex min-h-11 items-center gap-2.5">
              <input
                type="checkbox"
                checked={settings.speakTyped}
                onChange={(event) => onSettings({ speakTyped: event.target.checked })}
                className="size-5 accent-partner"
              />
              {t.conversation.speakTyped}
            </label>
          </div>
          <label className="flex items-center gap-2">
            <span className="sr-only">{t.conversation.language}</span>
            <select
              value={settings.partnerLanguage}
              disabled={micActive}
              onChange={(event) => onSettings({ partnerLanguage: event.target.value })}
              className="min-h-11 rounded-xl border border-control bg-surface px-3"
            >
              {PARTNER_LANGUAGES.map(({ tag, name }) => (
                <option key={tag} value={tag}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </section>
  )
}
