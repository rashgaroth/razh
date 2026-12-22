import type { Attached } from '../useLiveSession'
import { API_IMAGE_LIMIT, fitImage } from './shrink'

/** Mirrors the server's checks in `server/http/validate.ts` so a bad file is refused before it is read. */
const MB = 1024 * 1024
export const MAX_ATTACHMENTS = 10
/** Largest image picked; anything over the API's 5 MB is shrunk to fit before it is sent. */
const MAX_IMAGE = 25 * MB
const MAX_PDF = 10 * MB
const MAX_TOTAL = 24 * MB
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

/** A paste this long becomes a chip instead of text in the field (mirrors MAX_PASTE in `server/http/socket.ts`). */
const LONG_PASTE_CHARS = 2_000
const LONG_PASTE_LINES = 40
const MAX_PASTE = 500_000

/** Whether pasted text is long enough to ride as a chip rather than sit in the field. */
export function isLongPaste(text: string) {
  if (text.length > LONG_PASTE_CHARS) return true
  let lines = 1
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) if (++lines > LONG_PASTE_LINES) return true
  return false
}

/** A long paste as an attachment named after how many came before it, or why it cannot be one. */
export function pastedText(text: string, current: Attached[]): { added?: Attached; problem?: string } {
  if (current.length >= MAX_ATTACHMENTS) return { problem: `Up to ${MAX_ATTACHMENTS} attachments per message.` }
  if (text.length > MAX_PASTE) return { problem: `Pasted text is over ${MAX_PASTE.toLocaleString('en-US')} characters. Save it to a file and type @ to mention it.` }
  const n = current.filter((a) => a.kind === 'text').length + 1
  return { added: { id: crypto.randomUUID(), kind: 'text', name: `Pasted text ${n}`, mediaType: 'text/plain', data: text, url: '' } }
}

export const accepts = (pdf: boolean) => [...IMAGE_TYPES, ...(pdf ? ['application/pdf'] : [])].join(',')

function read(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/**
 * Turns picked, pasted or dropped files into attachments. Returns the ones
 * that fit and one line explaining the first file that did not.
 */
export async function toAttachments(files: File[], current: Attached[], pdf: boolean) {
  const added: Attached[] = []
  let total = current.reduce((n, a) => n + (a.kind === 'text' ? a.data.length : (a.data.length * 3) / 4), 0)
  let problem: string | undefined
  for (const file of files) {
    const isPdf = file.type === 'application/pdf'
    const isImage = IMAGE_TYPES.includes(file.type)
    if (!isImage && !(isPdf && pdf)) {
      problem ??= pdf
        ? `${file.name} is not an image or PDF. Type @ to mention a file in this folder.`
        : `${file.name} is not an image. Type @ to mention a file in this folder.`
      continue
    }
    if (current.length + added.length >= MAX_ATTACHMENTS) {
      problem ??= `Up to ${MAX_ATTACHMENTS} files per message.`
      break
    }
    if (file.size > (isPdf ? MAX_PDF : MAX_IMAGE)) {
      problem ??= `${file.name} is over ${isPdf ? 10 : 25} MB.`
      continue
    }
    const blob = isImage ? await fitImage(file).catch(() => undefined) : file
    if (!blob || (isImage && blob.size > API_IMAGE_LIMIT)) {
      problem ??= `${file.name} could not be shrunk under 5 MB.`
      continue
    }
    if (total + blob.size > MAX_TOTAL) {
      problem ??= 'Attachments are over 24 MB in total.'
      break
    }
    total += blob.size
    added.push({
      id: crypto.randomUUID(),
      kind: isPdf ? 'pdf' : 'image',
      // Pasted screenshots arrive as "image.png"; number them so chips stay apart.
      name: file.name === 'image.png' ? `Image ${current.length + added.length + 1}` : file.name,
      mediaType: blob.type,
      data: await read(blob),
      url: URL.createObjectURL(blob),
    })
  }
  return { added, problem }
}
