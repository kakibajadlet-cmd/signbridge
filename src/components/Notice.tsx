import { CircleAlert, Info } from 'lucide-react'
import type { ReactNode } from 'react'

const TONES = {
  error: 'bg-danger-tint text-record-deep border-record',
  warning: 'bg-warn-tint text-warn border-warn',
}

/** A problem the person needs to know about, announced to screen readers. */
export function Notice({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  const Icon = tone === 'error' ? CircleAlert : Info
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-2xl border px-4 py-3 ${TONES[tone]}`}
    >
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  )
}
