import { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import JwtService from '../../services/jwt.service.js'
import PushService from '../../services/push.service.js'

// Request-Body Struktur für /push/register
interface RegisterBody {
  token?: string
  platform?: string
  deviceId?: string
}

// Einheitliche Fehlerantwort
interface ErrorPayload { error: string; message?: string }

const pushRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const jwt = new JwtService()
  const push = new PushService()

  // Extrahiert das Bearer Token oder antwortet direkt 401 (kein Token)
  function extractBearerToken(req: FastifyRequest, reply: FastifyReply): string | null {
    const authHeader = req.headers['authorization']
    const match = authHeader && /^Bearer\s+(.+)$/i.exec(String(authHeader))
    if (!match) {
      reply.code(401).send({ error: 'unauthorized', message: 'Missing token' } satisfies ErrorPayload)
      return null
    }
    return match[1]
  }

  // Verifiziert Access Token und liefert numerische userId; sonst 401
  async function verifyAndExtractUserId(accessToken: string | null, reply: FastifyReply): Promise<number | null> {
    if (!accessToken) return null
    try {
      const payload = await jwt.verifyAccess(accessToken)
      const userId = Number(payload.sub)
      if (!Number.isFinite(userId) || userId <= 0) throw new Error('bad_sub')
      return userId
    } catch {
      reply.code(401).send({ error: 'unauthorized', message: 'Invalid token' } satisfies ErrorPayload)
      return null
    }
  }

  // POST /push/register – registriert oder aktualisiert ein Gerät
  app.post('/push/register', async (req, reply) => {
    const bearerToken = extractBearerToken(req, reply)
    const userId = await verifyAndExtractUserId(bearerToken, reply)
    if (!userId) return // Antwort bereits gesendet

    const body = (req.body || {}) as RegisterBody
    if (!body.token) return reply.code(400).send({ error: 'bad_request', message: 'token required' })

    try {
      push.storeToken({ userId, token: body.token, platform: body.platform, deviceId: body.deviceId })
      return reply.code(204).send()
    } catch (err) {
      const message = (err as Error).message
      if (message === 'invalid_expo_token') {
        console.warn('push_register_invalid_token', { token: body.token })
        return reply.code(400).send({ error: 'invalid_token' })
      }
      console.error('push_register_failed', { error: message })
      return reply.code(500).send({ error: 'internal_error' })
    }
  })

  // DELETE /push/register – entfernt einen einzelnen Gerätetoken
  app.delete('/push/register', async (req, reply) => {
    const bearerToken = extractBearerToken(req, reply)
    const userId = await verifyAndExtractUserId(bearerToken, reply)
    if (!userId) return

    const body = (req.body || {}) as { token?: string }
    if (!body.token) return reply.code(400).send({ error: 'bad_request', message: 'token required' })
    push.revokeToken(userId, body.token)
    return reply.code(204).send()
  })

  // DELETE /push/register/all – entfernt alle Geräte-Tokens des Nutzers
  app.delete('/push/register/all', async (req, reply) => {
    const bearerToken = extractBearerToken(req, reply)
    const userId = await verifyAndExtractUserId(bearerToken, reply)
    if (!userId) return
    const revokedCount = push.revokeAllTokens(userId)
    return reply.code(200).send({ revoked: revokedCount })
  })

  // GET /push/token/:token – prüft ob Token registriert (nicht revoked) ist
  // Auth notwendig um Enumeration einzuschränken
  app.get('/push/token/:token', async (req, reply) => {
    const bearerToken = extractBearerToken(req, reply)
    const userId = await verifyAndExtractUserId(bearerToken, reply)
    if (!userId) return

    const tokenParam = (req.params as { token?: string }).token
    if (!tokenParam) return reply.code(400).send({ error: 'bad_request', message: 'token param required' })
    const registered = push.isTokenRegistered(tokenParam)
    return reply.code(200).send({ token: tokenParam, registered })
  })
}

export default pushRoutes
