import type { LucideIcon } from 'lucide-react'
import type { ButtonHTMLAttributes } from 'react'

const TONES = {
  signer: 'bg-signer text-white hover:bg-signer-deep',
  partner: 'bg-partner text-white hover:bg-partner-deep',
  record: 'bg-record text-white hover:bg-record-deep',
  outline: 'border border-control bg-surface text-ink hover:bg-page',
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: keyof typeof TONES
  icon?: LucideIcon
}

export function Button({ tone = 'outline', icon: Icon, className = '', children, ...props }: Props) {
  return (
    <button
      type="button"
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 py-2 font-semibold transition-colors disabled:border-transparent disabled:bg-line disabled:text-muted ${TONES[tone]} ${className}`}
      {...props}
    >
      {Icon && <Icon aria-hidden className="size-5 shrink-0" />}
      {children}
    </button>
  )
}
