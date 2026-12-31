import { Hand, Keyboard, Mic, Square, Volume2 } from 'lucide-react'
import { useState } from 'react'
import { sameLanguage } from '../hooks/useSpeechSynthesis.ts'
import type { Message } from '../lib/conversation.ts'
import { useStrings } from '../lib/i18n.ts'
import { SignedVideo } from './SignedVideo.tsx'

const ICONS = { signed: Hand, typed: Keyboard, spoken: Mic }

interface Props {
  message: Message
  uiLanguage: string
  speaking: boolean
  canSpeak: boolean
  /** The server can make avatar videos. */
  canSign: boolean
  /** Show the avatar straight away instead of waiting for a click. */
  signAutomatically: boolean
  onPlay: () => void
  onStop: () => void
}

export function MessageItem(props: Props) {
  const { message, uiLanguage, speaking, canSpeak, canSign, signAutomatically, onPlay, onStop } = props
  const t = useStrings()
  const Icon = ICONS[message.kind]
  const signed = message.kind === 'signed'
  // Replies are for the signer, and the avatar knows English only.
  const signable = !signed && canSign && sameLanguage(message.lang, 'en')
  const [showSigning, setShowSigning] = useState(signable && signAutomatically)
  const action = `inline-flex min-h-11 items-center gap-2 rounded-lg px-2 font-semibold hover:underline ${signed ? 'text-signer' : 'text-partner'}`

  return (
    <li className={`flex animate-rise ${signed ? 'justify-start pr-6 sm:pr-10' : 'justify-end pl-6 sm:pl-10'}`}>
      <div
        className={`min-w-0 rounded-2xl border-2 px-4 py-3 ${showSigning ? 'w-full max-w-88' : ''} ${
          signed ? 'rounded-bl-md border-signer/25 bg-signer-tint' : 'rounded-br-md border-partner/25 bg-partner-tint'
        }`}
      >
        <p
          className={`flex flex-wrap items-center gap-x-2 text-[0.9375rem] font-semibold ${signed ? 'text-signer' : 'text-partner'}`}
        >
          <Icon aria-hidden className="size-4.5" />
          <span>{t.conversation.kinds[message.kind]}</span>
          <time dateTime={message.at.toISOString()} className="font-normal text-muted">
            {message.at.toLocaleTimeString(uiLanguage, { hour: '2-digit', minute: '2-digit' })}
          </time>
          {message.edited && <span className="font-normal text-muted">{t.conversation.edited}</span>}
        </p>
        <p lang={message.lang} className="mt-1 text-xl leading-snug break-words whitespace-pre-wrap">
          {message.text}
        </p>
        {showSigning && <SignedVideo text={message.text} />}
        <div className="-mb-1 -ml-2 flex flex-wrap">
          {canSpeak && (
            <button
              type="button"
              aria-label={speaking ? t.conversation.stop : t.conversation.playMessage(message.text)}
              onClick={speaking ? onStop : onPlay}
              className={action}
            >
              {speaking ? <Square aria-hidden className="size-4.5" /> : <Volume2 aria-hidden className="size-4.5" />}
              {speaking ? t.conversation.stop : t.conversation.play}
            </button>
          )}
          {signable && !showSigning && (
            <button type="button" onClick={() => setShowSigning(true)} className={action}>
              <Hand aria-hidden className="size-4.5" />
              {t.avatar.show}
            </button>
          )}
        </div>
      </div>
    </li>
  )
}
