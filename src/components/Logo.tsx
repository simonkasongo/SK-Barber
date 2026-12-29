// Logo officiel SK Barber (public/logo.jpg) présenté sur un jeton noir en plastique brillant (.token dans index.css).
export default function Logo({ size = 280, animated = true, className = '' }: { size?: number; animated?: boolean; className?: string }) {
  return (
    <span
      style={{ width: size, height: size }}
      className={`token ${animated ? 'logo-reveal' : ''} inline-flex max-w-full shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`}
    >
      {/* mix-blend-lighten : le fond noir de l'image disparaît, le logo semble imprimé sur le plastique */}
      <img src="/logo.jpg" alt="SK Barber" draggable={false} className="w-[93%] max-w-none select-none mix-blend-lighten" />
    </span>
  )
}
