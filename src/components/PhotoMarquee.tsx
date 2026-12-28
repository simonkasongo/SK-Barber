// Bandeau de photos qui défile lentement et en continu (page d'accueil).
// Les photos viennent de src/assets/photos (préparées par « npm run photos ») et défilent dans l'ordre de leur numéro.
const modules = import.meta.glob<string>('../assets/photos/*.{webp,jpg,jpeg,png}', { eager: true, import: 'default' })
const photos = Object.entries(modules)
  .map(([file, url]) => ({ n: parseInt(file.split('/').pop() ?? '', 10), url }))
  .filter((p) => !Number.isNaN(p.n))
  .sort((a, b) => a.n - b.n)

export default function PhotoMarquee({ className = '' }: { className?: string }) {
  if (!photos.length) return null
  // La liste est affichée deux fois : quand la première moitié est sortie, l'animation repart sans saut visible.
  const loop = [...photos, ...photos]
  return (
    <div
      className={`marquee w-full overflow-hidden ${className}`}
      style={{ ['--marquee-duration' as string]: `${photos.length * 6}s` }}
      aria-label="Photos du salon SK Barber"
      role="img"
    >
      <div className="marquee-track flex w-max gap-3">
        {loop.map((p, i) => (
          <img
            key={i}
            src={p.url}
            alt=""
            aria-hidden="true"
            draggable={false}
            loading={i < 6 ? 'eager' : 'lazy'}
            decoding="async"
            className="h-32 w-auto shrink-0 select-none rounded-xl border border-gold/25 object-cover shadow-[0_0_18px_rgba(0,0,0,.45)] sm:h-40"
          />
        ))}
      </div>
    </div>
  )
}
