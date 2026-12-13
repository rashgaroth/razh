/** Side of the square an uploaded agent picture is cut to, in pixels. */
export const PICTURE_SIZE = 256

/**
 * A picked image cut to a centered square and scaled to `PICTURE_SIZE` as
 * WebP, as base64: small enough for the server's limit whatever was picked.
 */
export async function squarePicture(file: Blob) {
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = new OffscreenCanvas(PICTURE_SIZE, PICTURE_SIZE)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No canvas.')
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, PICTURE_SIZE, PICTURE_SIZE)
  bitmap.close()
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return { mediaType: blob.type || 'image/webp', data: btoa(binary) }
}
