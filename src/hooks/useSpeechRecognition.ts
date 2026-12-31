import { useCallback, useEffect, useRef, useState } from 'react'

export type MicProblem = 'blocked' | 'missing' | 'no_speech' | 'network' | 'language' | 'failed'

/** The parts of the Web Speech API we use. TypeScript's DOM library doesn't ship the constructor. */
interface Recognition extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}

type RecognitionWindow = Window & {
  SpeechRecognition?: new () => Recognition
  webkitSpeechRecognition?: new () => Recognition
}

const PROBLEMS: Record<string, MicProblem> = {
  'not-allowed': 'blocked',
  'service-not-allowed': 'blocked',
  'audio-capture': 'missing',
  'no-speech': 'no_speech',
  network: 'network',
  'language-not-supported': 'language',
}

export function useSpeechRecognition(onRecognized: (text: string, lang: string) => void) {
  const [listening, setListening] = useState(false)
  const [starting, setStarting] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [problem, setProblem] = useState<MicProblem | null>(null)
  const current = useRef<Recognition | null>(null)
  const onRecognizedRef = useRef(onRecognized)
  useEffect(() => {
    onRecognizedRef.current = onRecognized
  })

  const { SpeechRecognition, webkitSpeechRecognition } = window as RecognitionWindow
  const Constructor = SpeechRecognition ?? webkitSpeechRecognition

  const start = useCallback(
    (lang: string) => {
      if (!Constructor || current.current) return
      const recognition = new Constructor()
      let text = ''
      let error: MicProblem | null = null

      recognition.lang = lang
      recognition.continuous = true
      recognition.interimResults = true
      recognition.onstart = () => {
        setStarting(false)
        setListening(true)
      }
      recognition.onresult = ({ results }) => {
        text = Array.from(results, (result) => result[0].transcript.trim())
          .join(' ')
          .trim()
        setTranscript(text)
      }
      recognition.onerror = (event) => {
        if (event.error !== 'aborted') error = PROBLEMS[event.error] ?? 'failed'
      }
      // Fires after Stop, after a long silence and after errors. Keep whatever was understood.
      recognition.onend = () => {
        if (current.current !== recognition) return
        current.current = null
        setStarting(false)
        setListening(false)
        setTranscript('')
        if (text) onRecognizedRef.current(text, lang)
        else setProblem(error)
      }

      setProblem(null)
      setTranscript('')
      setStarting(true)
      current.current = recognition
      try {
        recognition.start()
      } catch {
        current.current = null
        setStarting(false)
        setProblem('failed')
      }
    },
    [Constructor],
  )

  const stop = useCallback(() => current.current?.stop(), [])

  useEffect(
    () => () => {
      const recognition = current.current
      current.current = null
      recognition?.abort()
    },
    [],
  )

  return { supported: Boolean(Constructor), starting, listening, transcript, problem, start, stop }
}

export type Microphone = ReturnType<typeof useSpeechRecognition>
