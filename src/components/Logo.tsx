// Logo officiel SK Barber (public/logo.jpg) présenté dans un médaillon circulaire.
export default function Logo({ size = 280, animated = true, className = '' }: { size?: number; animated?: boolean; className?: string }) {
  return (
    <span
      style={{ width: size, height: size }}
      className={`${animated ? 'logo-reveal' : ''} inline-flex max-w-full shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-gold/70 bg-black shadow-[0_0_30px_rgba(212,175,55,.25)] ${className}`}
    >
      <img src="/logo.jpg" alt="SK Barber" draggable={false} className="w-[104%] max-w-none select-none" />
    </span>
  )
}
