import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { WAMessage, WASocket } from 'baileys'
import { APP_DIR } from '../core/guard'
import type { Deliver, InboxSource } from './source'
import { IMAGE_TYPES, MAX_IMAGE_BYTES, type Incoming } from './store'

/**
 * WhatsApp as an inbox source, through Baileys (WhatsApp Web's multi-device
 * protocol, linked to Dwi's own number by a QR scan). Baileys loads only once
 * WhatsApp is connected, so RAZH without WhatsApp pays nothing for it. Only
 * group chats some workspace listens to are read; their images are
 * downloaded, nothing else. RAZH never sends a message.
 */

export type WhatsAppStatus = {
  state: 'off' | 'connecting' | 'qr' | 'open'
  /** The pairing code to show as a QR while `state` is `qr`. */
  qr?: string
  /** The linked account, once open. */
  me?: string
  error?: string
}

export type Group = { id: string; name: string; size: number }

/** Baileys logs through a pino-shaped object; only warnings and errors are worth the console. */
const logger = {
  level: 'warn',
  child: () => logger,
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: (o: unknown, msg?: string) => console.warn('[whatsapp]', msg ?? o),
  error: (o: unknown, msg?: string) => console.error('[whatsapp]', msg ?? o),
}

const MAX_BACKOFF_MS = 60_000

/** The text of a message's content (unwrapped first): plain, extended (replies, links) or an image caption. */
export function textOf(c: WAMessage['message'] | undefined) {
  return (c?.conversation ?? c?.extendedTextMessage?.text ?? c?.imageMessage?.caption ?? '').trim()
}

type Deps = {
  /** Whether any workspace listens to this chat; other chats are never read. */
  listening: (chatId: string) => boolean
  onChange: () => void
  authDir?: string
}

export function createWhatsApp({ listening, onChange, authDir = join(APP_DIR, 'whatsapp') }: Deps) {
  let status: WhatsAppStatus = { state: 'off' }
  let sock: WASocket | undefined
  let deliver: Deliver | undefined
  let wanted = false
  let backoff = 3_000
  let retry: ReturnType<typeof setTimeout> | undefined
  const names = new Map<string, string>()

  const set = (next: WhatsAppStatus) => {
    status = next
    onChange()
  }

  async function handle(m: WAMessage) {
    const chatId = m.key.remoteJid
    if (!chatId?.endsWith('@g.us') || !listening(chatId) || !m.message || !deliver) return
    const { downloadMediaMessage, normalizeMessageContent } = await import('baileys')
    // Disappearing, view-once, edited and captioned-document messages wrap their content; unwrap it first.
    const content = normalizeMessageContent(m.message)
    const images: Incoming['images'] = []
    const img = content?.imageMessage
    const mediaType = img?.mimetype?.split(';')[0]
    if (img && mediaType && IMAGE_TYPES.includes(mediaType as never) && Number(img.fileLength ?? 0) <= MAX_IMAGE_BYTES) {
      try {
        const data = await downloadMediaMessage(m, 'buffer', {}, { logger, reuploadRequest: (msg) => sock!.updateMediaMessage(msg) })
        images.push({ mediaType, data })
      } catch (err) {
        console.error('[whatsapp] image download failed:', err)
      }
    }
    const text = textOf(content)
    if (!text && !images.length) return
    deliver({
      source: 'whatsapp',
      chatId,
      chatName: names.get(chatId),
      sender: m.pushName || m.key.participant || 'Unknown',
      text,
      images,
      at: Number(m.messageTimestamp ?? 0) * 1000 || Date.now(),
    })
  }

  // Two clicks (or a click and a reconnect timer) would otherwise each open a socket on one auth folder.
  let opening: Promise<void> | undefined
  const connect = () => (opening ??= open().finally(() => (opening = undefined)))

  async function open() {
    wanted = true
    clearTimeout(retry)
    if (sock) return
    set({ state: 'connecting' })
    const baileys = await import('baileys')
    // Renamed: it is not a React hook, whatever its name says to the linter.
    const { default: makeWASocket, useMultiFileAuthState: loadAuth, makeCacheableSignalKeyStore, DisconnectReason } = baileys
    mkdirSync(authDir, { recursive: true, mode: 0o700 })
    const { state, saveCreds } = await loadAuth(authDir)
    const s = makeWASocket({
      auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
      logger,
      // Less work and less to keep: no full history, no "online" presence on Dwi's phone. The initial sync stays on:
      // Baileys needs it for its LID mappings and warns that a session without them turns unstable.
      markOnlineOnConnect: false,
      syncFullHistory: false,
    })
    sock = s
    s.ev.on('creds.update', saveCreds)
    s.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
      if (qr) set({ state: 'qr', qr })
      if (connection === 'open') {
        backoff = 3_000
        set({ state: 'open', me: s.user?.name || s.user?.id?.split(':')[0] })
        void groups().catch(() => {})
      }
      if (connection !== 'close') return
      // A socket replaced by a reconnect may still report its own close.
      if (sock === s) sock = undefined
      // Closed on purpose (Disconnect, Log out, server stop): nothing to report or retry.
      if (!wanted) return set({ state: 'off' })
      const code = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        rmSync(authDir, { recursive: true, force: true })
        wanted = false
        return set({ state: 'off', error: 'WhatsApp logged this device out. Connect again to scan a new code.' })
      }
      if (code === DisconnectReason.connectionReplaced) {
        wanted = false
        return set({ state: 'off', error: 'Another WhatsApp Web session took over.' })
      }
      // 515 right after pairing is expected; anything else backs off so a server error is not a reconnect loop.
      const delay = code === DisconnectReason.restartRequired ? 0 : backoff
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS)
      set({ state: 'connecting', error: lastDisconnect?.error?.message })
      retry = setTimeout(() => void connect().catch(fail), delay)
    })
    s.ev.on('messages.upsert', ({ messages, type }) => {
      if (type !== 'notify') return
      for (const m of messages) void handle(m).catch((err) => console.error('[whatsapp] message dropped:', err))
    })
  }

  const fail = (err: unknown) => {
    sock = undefined
    set({ state: 'off', error: err instanceof Error ? err.message : String(err) })
  }

  /** Group chats the linked account is in, for picking which ones a workspace listens to. */
  async function groups(): Promise<Group[]> {
    if (!sock || status.state !== 'open') throw new Error('WhatsApp is not connected.')
    const all = await sock.groupFetchAllParticipating()
    const list = Object.values(all).map((g) => ({ id: g.id, name: g.subject || g.id, size: g.participants?.length ?? 0 }))
    for (const g of list) names.set(g.id, g.name)
    return list.sort((a, b) => a.name.localeCompare(b.name))
  }

  return {
    kind: 'whatsapp',
    /** Reconnects on its own when a device was linked before. */
    async start(d: Deliver) {
      deliver = d
      if (existsSync(join(authDir, 'creds.json'))) await connect().catch(fail)
    },
    async stop() {
      wanted = false
      clearTimeout(retry)
      sock?.end(undefined)
      sock = undefined
    },
    connect: () => connect().catch(fail),
    /** Disconnects and forgets the linked device. */
    async logout() {
      wanted = false
      clearTimeout(retry)
      await sock?.logout().catch(() => {})
      sock = undefined
      rmSync(authDir, { recursive: true, force: true })
      set({ state: 'off' })
    },
    status: () => status,
    groups,
  } satisfies InboxSource & Record<string, unknown>
}

export type WhatsApp = ReturnType<typeof createWhatsApp>
