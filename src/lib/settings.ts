import { useCallback, useEffect, useState } from 'react'

export type UiLanguage = 'en' | 'ru'
export type TextSize = 'normal' | 'large' | 'largest'

export interface Settings {
  uiLanguage: UiLanguage
  /** Language the hearing person speaks and types. */
  partnerLanguage: string
  textSize: TextSize
  highContrast: boolean
  reduceMotion: boolean
  /** Read every recording again after its live translation. */
  doubleCheck: boolean
  speakTranslations: boolean
  speakTyped: boolean
  /** Show English replies as an ASL video straight away. */
  signReplies: boolean
  voiceUri: string
  speechRate: number
}

export const PARTNER_LANGUAGES = [
  { tag: 'en-US', name: 'English (US)' },
  { tag: 'en-GB', name: 'English (UK)' },
  { tag: 'es-ES', name: 'Español' },
  { tag: 'fr-FR', name: 'Français' },
  { tag: 'de-DE', name: 'Deutsch' },
  { tag: 'ru-RU', name: 'Русский' },
]

const STORAGE_KEY = 'signbridge.settings'

const DEFAULTS: Settings = {
  uiLanguage: 'en',
  partnerLanguage: 'en-US',
  textSize: 'normal',
  highContrast: false,
  reduceMotion: false,
  doubleCheck: true,
  speakTranslations: false,
  speakTyped: true,
  signReplies: true,
  voiceUri: '',
  speechRate: 1,
}

function load(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') }
  } catch {
    return DEFAULTS
  }
}

/** Preferences only: messages and video are never stored. */
export function useSettings() {
  const [settings, setSettings] = useState(load)

  useEffect(() => {
    const root = document.documentElement
    root.lang = settings.uiLanguage
    root.dataset.textSize = settings.textSize
    root.dataset.contrast = settings.highContrast ? 'high' : 'normal'
    root.dataset.motion = settings.reduceMotion ? 'reduced' : 'full'
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {
      // Private browsing can refuse storage. The settings still work for this visit.
    }
  }, [settings])

  const update = useCallback((patch: Partial<Settings>) => setSettings((current) => ({ ...current, ...patch })), [])
  return [settings, update] as const
}
