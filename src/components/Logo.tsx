/** A bridge between two people: blue signs, violet speaks. */
export function Logo({ className = 'size-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" aria-hidden className={className}>
      <path d="M8 26a12 12 0 0 1 24 0" className="stroke-ink" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M20 14v12M14 16v10M26 16v10" className="stroke-control" strokeWidth="2" strokeLinecap="round" />
      <circle cx="7.5" cy="28" r="5" className="fill-signer" />
      <circle cx="32.5" cy="28" r="5" className="fill-partner" />
    </svg>
  )
}
