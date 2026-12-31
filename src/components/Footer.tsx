import { useStrings } from '../lib/i18n.ts'
import type { Panel } from './Header.tsx'
import { Logo } from './Logo.tsx'

export function Footer({ onOpen }: { onOpen: (panel: Panel) => void }) {
  const t = useStrings()
  const link = 'min-h-11 rounded-lg px-2 font-semibold underline underline-offset-4 hover:text-signer'
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-6 sm:px-6">
        <p className="flex items-center gap-2.5">
          <Logo className="size-8" />
          <span>
            <strong className="block">SignBridge</strong>
            <span className="text-muted">{t.mission}</span>
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={link} onClick={() => onOpen('privacy')}>
            {t.nav.privacy}
          </button>
          <button type="button" className={link} onClick={() => onOpen('accessibility')}>
            {t.nav.accessibility}
          </button>
        </div>
      </div>
    </footer>
  )
}
