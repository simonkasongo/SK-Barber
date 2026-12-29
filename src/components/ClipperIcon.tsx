// Tondeuse (dessin SVG) assortie au nom « SK Barber » : corps noir brillant, contour, lame et interrupteur dorés.
import { useId } from 'react'

export default function ClipperIcon({ size = 26, className = '' }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '')
  const gold = `gold-${id}`, body = `body-${id}`, shine = `shine-${id}`
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff3b0" />
          <stop offset=".35" stopColor="#f1d77a" />
          <stop offset="1" stopColor="#b8901f" />
        </linearGradient>
        <linearGradient id={body} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#3a3a3a" />
          <stop offset=".35" stopColor="#141414" />
          <stop offset="1" stopColor="#000" />
        </linearGradient>
        <linearGradient id={shine} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f1d77a" stopOpacity=".9" />
          <stop offset="1" stopColor="#f1d77a" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Légère inclinaison, comme une tondeuse tenue en main */}
      <g transform="rotate(-18 16 16)">
        {/* Dents de la lame */}
        <path d="M9 5.2V3.2M11.2 5.2V2.6M13.4 5.2V3.2M15.6 5.2V2.6M17.8 5.2V3.2M20 5.2V2.6M22.2 5.2V3.2" stroke={`url(#${gold})`} strokeWidth="1.1" strokeLinecap="round" />
        {/* Tête (lame) */}
        <rect x="7.6" y="4.8" width="16.8" height="4.2" rx="1.2" fill={`url(#${gold})`} />
        {/* Corps noir brillant, contour doré */}
        <path d="M8.6 9H23.4L21.6 25.4C21.3 28.4 19.2 30 16 30S10.7 28.4 10.4 25.4Z" fill={`url(#${body})`} stroke={`url(#${gold})`} strokeWidth="1.1" strokeLinejoin="round" />
        {/* Reflet sur le côté gauche du corps */}
        <path d="M10.6 10.6 11.8 24.6" stroke={`url(#${shine})`} strokeWidth="1.2" strokeLinecap="round" />
        {/* Interrupteur */}
        <rect x="14.3" y="13" width="3.4" height="6.4" rx="1.7" fill={`url(#${gold})`} />
        {/* Grip (rainures) */}
        <path d="M13.8 22.4H18.2M14 24.2H18" stroke="#d4af37" strokeOpacity=".55" strokeWidth=".8" strokeLinecap="round" />
      </g>
    </svg>
  )
}
