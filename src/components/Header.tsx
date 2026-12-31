import { CircleHelp, Languages, Settings as SettingsIcon } from 'lucide-react'
import { useStrings } from '../lib/i18n.ts'
import type { UiLanguage } from '../lib/settings.ts'
import { Logo } from './Logo.tsx'

export type Panel = 'how' | 'privacy' | 'accessibility' | 'settings'

interface Props {
  language: UiLanguage
  onLanguage: (language: UiLanguage) => void
  onOpen: (panel: Panel) => void
}

export function Header({ language, onLanguage, onOpen }: Props) {
  const t = useStrings()
  const item = 'inline-flex min-h-12 items-center gap-2 rounded-xl px-3 font-semibold hover:bg-page'
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 sm:px-6">
        <a href="/" className="flex items-center gap-2.5 rounded-xl text-xl font-bold">
          <Logo />
          SignBridge
        </a>
        <nav aria-label={t.nav.label} className="flex flex-wrap items-center gap-1">
          <button type="button" className={item} onClick={() => onOpen('how')} aria-label={t.nav.how}>
            <CircleHelp aria-hidden className="size-5" />
            <span className="hidden sm:inline">{t.nav.how}</span>
          </button>
          <button type="button" className={item} onClick={() => onOpen('settings')} aria-label={t.nav.settings}>
            <SettingsIcon aria-hidden className="size-5" />
            <span className="hidden sm:inline">{t.nav.settings}</span>
          </button>
          <label className={`${item} cursor-pointer`}>
            <Languages aria-hidden className="size-5" />
            <span className="sr-only">{t.interfaceLanguage}</span>
            <select
              value={language}
              onChange={(event) => onLanguage(event.target.value as UiLanguage)}
              className="min-h-12 bg-transparent font-semibold"
            >
              <option value="en">English</option>
              <option value="ru">Русский</option>
            </select>
          </label>
        </nav>
      </div>
    </header>
  )
}
