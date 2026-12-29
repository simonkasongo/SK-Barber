import { ReactNode } from 'react'
import { X } from 'lucide-react'

export default function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="pop-in max-h-[92dvh] w-full max-w-md overflow-auto rounded-t-2xl border border-line bg-panel p-5 sm:rounded-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="mb-4 flex items-center justify-between"><h2 className="font-display text-lg">{title}</h2><button onClick={onClose} aria-label="Fermer"><X size={20} /></button></div>
        {children}
      </div>
    </div>
  )
}
