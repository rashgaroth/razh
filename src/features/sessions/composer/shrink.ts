/** The API refuses images over 5 MB (mirrors MAX_IMAGE in `server/http/validate.ts`). */
export const API_IMAGE_LIMIT = 5 * 1024 * 1024
/** Long edge of a shrunk image. The API scales images to about 1568 px anyway, so this loses nothing the model would see. */
const LONG_EDGE = 2048

/**
 * An image the API will take: the file itself when it is within the limit,
 * otherwise scaled down and re-encoded as WebP (JPEG where the browser cannot
 * encode WebP), lowering the quality until it fits. An animated GIF keeps only
 * its first frame.
 */
export async function fitImage(file: File): Promise<Blob> {
  if (file.size <= API_IMAGE_LIMIT) return file
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height))
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  // A browser that cannot encode WebP hands back a PNG instead, so JPEG takes over.
  const type = (await canvas.convertToBlob({ type: 'image/webp', quality: 0 })).type === 'image/webp' ? 'image/webp' : 'image/jpeg'
  let blob: Blob = file
  // Photos fit at the first quality; only very noisy images need the lower ones.
  for (const quality of [0.9, 0.75, 0.6]) {
    blob = await canvas.convertToBlob({ type, quality })
    if (blob.size <= API_IMAGE_LIMIT) break
  }
  return blob
}
