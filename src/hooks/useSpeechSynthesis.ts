import { useCallback, useEffect, useRef, useState } from 'react'

const supported = typeof window !== 'undefined' && 'speechSynthesis' in window

/** Voice setting that always uses Sign-Speak's online voice. */
export const SIGN_SPEAK_VOICE = 'sign-speak'

export const sameLanguage = (a: string, b: string) =>
  a.toLowerCase().split(/[-_]/)[0] === b.toLowerCase().split(/[-_]/)[0]

interface SpeakOptions {
  lang: string
  voiceUri: string
  rate: number
}

/** The chosen voice if it speaks the language, otherwise the best match the device has. */
function pickVoice(voices: SpeechSynthesisVoice[], { lang, voiceUri }: SpeakOptions) {
  const matching = voices.filter((voice) => sameLanguage(voice.lang, lang))
  return (
    matching.find((voice) => voice.voiceURI === voiceUri) ??
    matching.find((voice) => voice.lang.replace('_', '-') === lang && voice.default) ??
    matching.find((voice) => voice.lang.replace('_', '-') === lang) ??
    matching[0]
  )
}

/** Audio from Sign-Speak by text: replaying is instant and costs nothing. */
const onlineAudio = new Map<string, Promise<string>>()

function getOnlineAudio(text: string): Promise<string> {
  let audio = onlineAudio.get(text)
  if (!audio) {
    audio = fetch('/api/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    }).then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return URL.createObjectURL(await response.blob())
    })
    onlineAudio.set(text, audio)
    audio.catch(() => onlineAudio.delete(text))
  }
  return audio
}

/** Speaks with the device's own voices, and with Sign-Speak's when the device has no English one. */
export function useSpeechSynthesis() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const run = useRef(0)
  const player = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    if (!supported) return
    const load = () => setVoices(speechSynthesis.getVoices())
    load()
    speechSynthesis.addEventListener('voiceschanged', load)
    return () => speechSynthesis.removeEventListener('voiceschanged', load)
  }, [])

  const silence = useCallback(() => {
    run.current += 1
    if (supported) speechSynthesis.cancel()
    player.current?.pause()
    player.current = null
  }, [])

  useEffect(() => silence, [silence])

  const stop = useCallback(() => {
    silence()
    setSpeakingId(null)
  }, [silence])

  const speak = useCallback(
    (id: string, text: string, options: SpeakOptions) => {
      silence()
      const thisRun = run.current
      setFailed(false)
      setSpeakingId(id)
      const finish = (failure: boolean) => {
        if (run.current !== thisRun) return // Another message or Stop interrupted this one.
        setSpeakingId(null)
        setFailed(failure)
      }

      const voice = supported ? pickVoice(speechSynthesis.getVoices(), options) : undefined
      const online = sameLanguage(options.lang, 'en') && (!voice || options.voiceUri === SIGN_SPEAK_VOICE)
      if (online) {
        getOnlineAudio(text)
          .then(async (url) => {
            if (run.current !== thisRun) return
            const audio = new Audio(url)
            audio.playbackRate = options.rate
            audio.onended = () => finish(false)
            audio.onerror = () => finish(true)
            player.current = audio
            await audio.play()
          })
          .catch(() => finish(true))
        return
      }
      if (!supported) {
        finish(true)
        return
      }

      // Chrome cuts off long utterances, so each sentence is queued on its own.
      const sentences = text.match(/[^.!?…]+[.!?…]*\s*/g) ?? [text]
      sentences.forEach((sentence, index) => {
        const utterance = new SpeechSynthesisUtterance(sentence.trim())
        utterance.lang = voice?.lang ?? options.lang
        utterance.rate = options.rate
        if (voice) utterance.voice = voice
        utterance.onend = () => index === sentences.length - 1 && finish(false)
        utterance.onerror = () => finish(true)
        speechSynthesis.speak(utterance)
      })
    },
    [silence],
  )

  /** English always works, thanks to the online voice. */
  const canSpeak = (lang: string) => supported || sameLanguage(lang, 'en')

  return { voices, speakingId, failed, canSpeak, speak, stop }
}

export type SpeechOutput = ReturnType<typeof useSpeechSynthesis>
