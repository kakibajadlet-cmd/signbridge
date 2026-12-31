import { useStrings } from '../lib/i18n.ts'
import { Dialog } from './Dialog.tsx'

export function InfoDialog({ topic, onClose }: { topic: 'how' | 'privacy' | 'accessibility'; onClose: () => void }) {
  const t = useStrings()

  if (topic === 'how') {
    return (
      <Dialog title={t.how.title} onClose={onClose}>
        <ol className="space-y-4">
          {t.how.steps.map((step, index) => (
            <li key={step.title} className="flex gap-4">
              <span
                aria-hidden
                className={`grid size-10 shrink-0 place-items-center rounded-full font-bold text-white ${index < 3 ? 'bg-signer' : 'bg-partner'}`}
              >
                {index + 1}
              </span>
              <div>
                <h3 className="text-lg font-bold">{step.title}</h3>
                <p>{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-6 rounded-2xl border border-warn bg-warn-tint px-4 py-3 text-warn">{t.how.limits}</p>
      </Dialog>
    )
  }

  const { title, points } = t[topic]
  return (
    <Dialog title={title} onClose={onClose}>
      <ul className="list-disc space-y-3 pl-5">
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
    </Dialog>
  )
}
