import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { CameraPanel } from './components/CameraPanel.tsx'
import { ConversationPanel } from './components/ConversationPanel.tsx'
import { Footer } from './components/Footer.tsx'
import { Header, type Panel } from './components/Header.tsx'
import { InfoDialog } from './components/InfoDialog.tsx'
import { Notice } from './components/Notice.tsx'
import { SettingsDialog } from './components/SettingsDialog.tsx'
import { TranslationPanel } from './components/TranslationPanel.tsx'
import { useCamera } from './hooks/useCamera.ts'
import { useLiveSession } from './hooks/useLiveSession.ts'
import { useRecorder } from './hooks/useRecorder.ts'
import { useSecondLook } from './hooks/useSecondLook.ts'
import { useSpeechRecognition } from './hooks/useSpeechRecognition.ts'
import { useSpeechSynthesis } from './hooks/useSpeechSynthesis.ts'
import { useTranslation } from './hooks/useTranslation.ts'
import { getStatus, type ServerStatus } from './lib/api.ts'
import { conversationReducer, type MessageKind } from './lib/conversation.ts'
import { strings, StringsProvider } from './lib/i18n.ts'
import { useSettings } from './lib/settings.ts'

/** IRIS 5 translates ASL into English. */
const TRANSLATION_LANGUAGE = 'en-US'
const DEFAULT_MAX_SECONDS = 30

export function App() {
  const [settings, updateSettings] = useSettings()
  const t = strings[settings.uiLanguage]
  const [panel, setPanel] = useState<Panel | null>(null)
  const [server, setServer] = useState<ServerStatus | 'loading' | 'offline'>('loading')
  const [messages, dispatch] = useReducer(conversationReducer, [])
  const [handsFree, setHandsFree] = useState(false)
  const [handsFreeLost, setHandsFreeLost] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    getStatus().then(setServer, () => setServer('offline'))
  }, [])
  const status = typeof server === 'object' ? server : null
  const maxSeconds = status?.maxClipSeconds ?? DEFAULT_MAX_SECONDS
  // "unreachable" may be a passing problem, so recording stays available and a failure is reported then.
  const canTranslate = status?.keyState === 'valid' || status?.keyState === 'unreachable'

  const speech = useSpeechSynthesis()
  const addMessage = useCallback((id: string, kind: MessageKind, text: string, lang: string) => {
    dispatch({ type: 'add', message: { id, kind, text, lang, at: new Date() } })
  }, [])

  const microphone = useSpeechRecognition((text, lang) => addMessage(crypto.randomUUID(), 'spoken', text, lang))

  function speak(id: string, text: string, lang: string) {
    microphone.stop() // Otherwise the app would listen to its own voice.
    speech.speak(id, text, { lang, voiceUri: settings.voiceUri, rate: settings.speechRate })
  }

  const translation = useTranslation((id, text, clip) => {
    addMessage(id, 'signed', text, TRANSLATION_LANGUAGE)
    if (clip && settings.doubleCheck) void second.look(clip, id, text)
    if (settings.speakTranslations) speak(id, text, TRANSLATION_LANGUAGE)
  })

  const second = useSecondLook(translation.addSeconds)
  const camera = useCamera()
  const live = useLiveSession({
    stream: camera.stream,
    enabled: canTranslate,
    handsFree,
    // Hands-free picks up stray movement too. An empty result there is not worth a warning.
    onHandsFreeResult: (result) => result.text && translation.receive(result),
    onHandsFreeLost: () => {
      setHandsFree(false)
      setHandsFreeLost(true)
    },
    onUsage: translation.addSeconds,
  })
  const recorder = useRecorder({
    stream: camera.stream,
    videoRef,
    maxSeconds,
    onStart: () => {
      second.stop()
      live.begin()
      void camera.playSample().then((played) => {
        // Hands come to rest first, like a person's would.
        if (played) setTimeout(() => recorder.stop(), 600)
      })
    },
    onClip: (clip) => {
      camera.restSample()
      void translation.translate(clip, live.finish())
    },
    onDiscard: () => {
      camera.restSample()
      live.abandon()
    },
  })

  const setupProblem =
    server === 'offline' ? 'offline' : status && status.keyState !== 'valid' ? status.keyState : null

  return (
    <StringsProvider value={t}>
      <a
        href="#workspace"
        className="absolute left-4 z-10 -translate-y-24 rounded-xl bg-ink px-5 py-3 font-semibold text-white focus:translate-y-3"
      >
        {t.skipToWorkspace}
      </a>
      <Header
        language={settings.uiLanguage}
        onLanguage={(uiLanguage) => updateSettings({ uiLanguage })}
        onOpen={setPanel}
      />

      <main id="workspace" tabIndex={-1} className="mx-auto max-w-7xl px-4 pt-6 pb-10 outline-none sm:px-6 sm:pt-8">
        <div className="mb-6 max-w-3xl">
          <h1 className="text-3xl leading-tight font-bold text-balance sm:text-4xl">{t.intro.title}</h1>
          <p className="mt-2 text-lg text-muted">{t.intro.text}</p>
        </div>

        {(setupProblem || status?.officialApi === false) && (
          <div className="mb-6 space-y-3">
            {setupProblem && <Notice tone="warning">{t.setup[setupProblem]}</Notice>}
            {status?.officialApi === false && <Notice tone="warning">{t.setup.notOfficial}</Notice>}
          </div>
        )}

        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="grid min-w-0 grid-cols-1 gap-6">
            <CameraPanel
              camera={camera}
              recorder={recorder}
              live={live}
              videoRef={videoRef}
              maxSeconds={maxSeconds}
              canTranslate={canTranslate}
              busy={translation.busy}
              handsFree={handsFree}
              handsFreeLost={handsFreeLost}
              onSample={() => {
                setHandsFree(false)
                void camera.startSample()
              }}
              onHandsFree={(next) => {
                setHandsFreeLost(false)
                setHandsFree(next)
              }}
            />
            <TranslationPanel
              translation={translation}
              speech={speech}
              signing={recorder.phase === 'recording' || (handsFree && live.signing)}
              live={live.status === 'ready'}
              interim={live.interim}
              onPlay={(id, text) => speak(id, text, TRANSLATION_LANGUAGE)}
              secondLook={second.secondLook}
              onEdit={(id, text) => {
                second.stop()
                dispatch({ type: 'edit', id, text })
              }}
              onSignAgain={
                camera.stream && !handsFree
                  ? (id, heard) => {
                      speech.stop()
                      // What the other person already heard stays in the history.
                      if (!heard) dispatch({ type: 'remove', id })
                      translation.clear()
                      live.prepare()
                      recorder.start()
                    }
                  : null
              }
            />
          </div>
          <ConversationPanel
            messages={messages}
            settings={settings}
            onSettings={updateSettings}
            canSign={canTranslate}
            speech={speech}
            microphone={microphone}
            onPlay={(message) => speak(message.id, message.text, message.lang)}
            onSend={(text) => {
              const id = crypto.randomUUID()
              addMessage(id, 'typed', text, settings.partnerLanguage)
              if (settings.speakTyped) speak(id, text, settings.partnerLanguage)
            }}
            onStartMicrophone={() => {
              speech.stop()
              microphone.start(settings.partnerLanguage)
            }}
            onClear={() => {
              speech.stop()
              dispatch({ type: 'clear' })
            }}
          />
        </div>
      </main>

      <Footer onOpen={setPanel} />

      {panel === 'settings' && (
        <SettingsDialog
          settings={settings}
          onChange={updateSettings}
          speech={speech}
          onClose={() => setPanel(null)}
        />
      )}
      {panel && panel !== 'settings' && <InfoDialog topic={panel} onClose={() => setPanel(null)} />}
    </StringsProvider>
  )
}
