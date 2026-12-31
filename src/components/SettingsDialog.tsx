import { Square, Volume2 } from 'lucide-react'
import { sameLanguage, SIGN_SPEAK_VOICE, type SpeechOutput } from '../hooks/useSpeechSynthesis.ts'
import { useStrings } from '../lib/i18n.ts'
import type { Settings, TextSize } from '../lib/settings.ts'
import { Button } from './Button.tsx'
import { Dialog } from './Dialog.tsx'

const TEST_ID = 'voice-test'
const SIZES: TextSize[] = ['normal', 'large', 'largest']

interface Props {
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
  speech: SpeechOutput
  onClose: () => void
}

function Toggle(props: { label: string; hint?: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-12 items-start gap-3 py-2">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(event) => props.onChange(event.target.checked)}
        className="mt-0.5 size-6 shrink-0 accent-signer"
      />
      <span>
        {props.label}
        {props.hint && <span className="block text-muted">{props.hint}</span>}
      </span>
    </label>
  )
}

export function SettingsDialog({ settings, onChange, speech, onClose }: Props) {
  const t = useStrings()
  const englishVoices = speech.voices.filter((voice) => sameLanguage(voice.lang, 'en'))
  const testing = speech.speakingId === TEST_ID

  return (
    <Dialog title={t.settings.title} onClose={onClose}>
      <h3 className="mb-2 text-lg font-bold">{t.settings.reading}</h3>
      <fieldset>
        <legend className="mb-2">{t.settings.textSize}</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {SIZES.map((size) => (
            <label
              key={size}
              className="flex min-h-12 items-center gap-2.5 rounded-xl border border-control px-4 has-checked:border-signer has-checked:bg-signer-tint has-checked:font-semibold"
            >
              <input
                type="radio"
                name="text-size"
                checked={settings.textSize === size}
                onChange={() => onChange({ textSize: size })}
                className="size-5 accent-signer"
              />
              {t.settings.sizes[size]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-2">
        <Toggle
          label={t.settings.highContrast}
          checked={settings.highContrast}
          onChange={(highContrast) => onChange({ highContrast })}
        />
        <Toggle
          label={t.settings.reduceMotion}
          checked={settings.reduceMotion}
          onChange={(reduceMotion) => onChange({ reduceMotion })}
        />
      </div>

      <h3 className="mt-6 text-lg font-bold">{t.settings.translation}</h3>
      <Toggle
        label={t.settings.doubleCheck}
        hint={t.settings.doubleCheckHint}
        checked={settings.doubleCheck}
        onChange={(doubleCheck) => onChange({ doubleCheck })}
      />

      <h3 className="mt-6 mb-2 text-lg font-bold">{t.settings.voice}</h3>
      <div className="space-y-4">
        <label className="block">
          {t.settings.voiceFor}
          <select
            value={settings.voiceUri}
            onChange={(event) => onChange({ voiceUri: event.target.value })}
            className="mt-1 block min-h-12 w-full rounded-xl border border-control bg-surface px-3"
          >
            <option value="">{t.settings.voiceAuto}</option>
            {englishVoices.map((voice) => (
              <option key={voice.voiceURI} value={voice.voiceURI}>
                {voice.name} ({voice.lang})
              </option>
            ))}
            <option value={SIGN_SPEAK_VOICE}>{t.settings.signSpeakVoice}</option>
          </select>
        </label>
        {englishVoices.length === 0 && <p className="text-muted">{t.settings.noVoices}</p>}
        <label className="block">
          <span className="flex justify-between">
            {t.settings.speed}
            <output className="font-semibold tabular-nums">{settings.speechRate.toFixed(1)}×</output>
          </span>
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.1}
            value={settings.speechRate}
            onChange={(event) => onChange({ speechRate: Number(event.target.value) })}
            className="mt-2 h-8 w-full accent-signer"
          />
        </label>
        <Button
          icon={testing ? Square : Volume2}
          onClick={() =>
            testing
              ? speech.stop()
              : speech.speak(TEST_ID, t.settings.testText, {
                  lang: 'en-US',
                  voiceUri: settings.voiceUri,
                  rate: settings.speechRate,
                })
          }
        >
          {testing ? t.translation.stop : t.settings.test}
        </Button>
        <Toggle
          label={t.settings.speakTranslations}
          hint={t.settings.speakTranslationsHint}
          checked={settings.speakTranslations}
          onChange={(speakTranslations) => onChange({ speakTranslations })}
        />
      </div>
    </Dialog>
  )
}
