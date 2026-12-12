import { whatsapp } from '../../app'
import { errorMessage, json, type Route } from '../respond'

/** WhatsApp's link to RAZH: its state and pairing QR, connect, log out, and the groups to listen to. */
export const whatsappRoutes: Route = async (req, url) => {
  const { method } = req
  const { pathname } = url
  if (!pathname.startsWith('/api/whatsapp')) return undefined

  if (method === 'GET' && pathname === '/api/whatsapp') return json(whatsapp.status())
  if (method === 'GET' && pathname === '/api/whatsapp/groups') {
    try {
      return json(await whatsapp.groups())
    } catch (err) {
      return json({ error: errorMessage(err) }, 409)
    }
  }
  if (method === 'POST' && pathname === '/api/whatsapp/connect') {
    void whatsapp.connect()
    return json({ ok: true })
  }
  if (method === 'POST' && pathname === '/api/whatsapp/logout') {
    await whatsapp.logout()
    return json({ ok: true })
  }
  return undefined
}
