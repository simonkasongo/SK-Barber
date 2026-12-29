// Prépare une photo dans le navigateur avant l'envoi : redressée selon l'orientation du téléphone,
// redimensionnée, réencodée en WebP (ou JPEG si le navigateur ne sait pas produire du WebP, ex. Safari).
// Le réencodage ne conserve AUCUNE métadonnée : la position GPS, le modèle du téléphone et la date disparaissent.

async function decode(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { /* format non décodable ainsi : essai via <img> */ }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } catch {
    throw new Error("Format d'image non pris en charge par ce navigateur (essayez une photo JPEG ou PNG).")
  } finally { URL.revokeObjectURL(url) }
}

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const as = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality))
  return as('image/webp').then(async (b) => (b && b.type === 'image/webp' ? b : (await as('image/jpeg')) ?? Promise.reject(new Error("Conversion de l'image impossible."))))
}

function draw(src: ImageBitmap | HTMLImageElement, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, 0, 0, w, h)
  return c
}

/** Vignette (480 px de haut, bandeau) et grand format (1280 px max, agrandissement), comme « npm run photos ». */
export async function preparePhoto(file: Blob): Promise<{ thumb: Blob; large: Blob }> {
  const img = await decode(file)
  const W = img.width, H = img.height
  if (!W || !H) throw new Error('Image vide.')
  const kThumb = Math.min(1, 480 / H)
  const kLarge = Math.min(1, 1280 / Math.max(W, H))
  const [thumb, large] = await Promise.all([
    encode(draw(img, Math.round(W * kThumb), Math.round(H * kThumb)), 0.74),
    encode(draw(img, Math.round(W * kLarge), Math.round(H * kLarge)), 0.8),
  ])
  if ('close' in img) img.close()
  return { thumb, large }
}

/** Contenu d'un fichier en base64 (sans le préfixe « data: ») */
export const toBase64 = (b: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
  r.onerror = () => reject(new Error('Lecture du fichier impossible.'))
  r.readAsDataURL(b)
})
