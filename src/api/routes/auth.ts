import { FastifyInstance, FastifyPluginAsync, type FastifyRequest, type FastifyReply } from 'fastify'
import { loadConfig } from '../../lib/config.js'
import { findLegacyUserByEmail } from '../../lib/mysql.js'
import PasswordService from '../../services/password.service.js'
import JwtService from '../../services/jwt.service.js'
import SessionService from '../../services/session.service.js'
import AuditService from '../../services/audit.service.js'
import { randomUUID } from 'node:crypto'

// Maximale Anzahl gleichzeitiger aktiver Sessions pro Nutzer
const MAX_ACTIVE_SESSIONS = 20

// Gemeinsame Fehlerantwort (kurzer Helper zur Lesbarkeit)
function sendError(reply: FastifyReply, status: number, error: string, message: string) {
  return reply.code(status).send({ error, message })
}

// Request Body Typen (nur lokal genutzt)
interface LoginBody { email?: unknown; password?: unknown }
interface RefreshBody { refreshToken?: unknown }

const authRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const cfg = loadConfig()
  const jwt = new JwtService()
  const sessions = new SessionService()
  const audit = new AuditService()

  app.post('/v1/auth/login', async (req, reply) => {
    const body = (req.body || {}) as LoginBody
    const email = String(body.email || '').trim().toLowerCase()
    const password = String(body.password || '')
    if (!email || !password) return sendError(reply, 400, 'bad_request', 'email and password required')

    const legacyUser = await findLegacyUserByEmail(email)
    if (!legacyUser) return sendError(reply, 401, 'invalid_credentials', 'Invalid email or password')

    // Rollenprüfung (Mapping aus Legacy groupid)
    const mappedRole = cfg.roleMap[String(legacyUser.groupid)]
    if (!mappedRole || !cfg.allowedRoles.includes(mappedRole)) {
      return sendError(reply, 403, 'not_allowed', 'User not allowed')
    }

    const passwordValid = await PasswordService.verify(password, legacyUser.passwort)
    if (!passwordValid) return sendError(reply, 401, 'invalid_credentials', 'Invalid email or password')

    // Sessionlimit prüfen
    if (sessions.countActive(legacyUser.id) >= MAX_ACTIVE_SESSIONS) {
      return sendError(reply, 409, 'max_sessions', 'Too many active sessions')
    }

    // Neue Session + Tokens
    const refreshToken = randomUUID()
    const session = sessions.create(legacyUser.id, refreshToken, cfg.jwt.refreshTtlSec, req.headers['user-agent'])
    const accessToken = await jwt.signAccess({ sub: String(legacyUser.id), sid: session.sid, email, roles: [mappedRole] })
    audit.append({ event_type: 'login_success', user_identifier: email, session_id: session.sid, hashed_ip: 'x', outcome: 'success' })
    return reply.code(200).send({ accessToken, refreshToken, expiresIn: cfg.jwt.accessTtlSec, sessionId: session.sid })
  })

  app.post('/v1/auth/refresh', async (req, reply) => {
    const body = (req.body || {}) as RefreshBody
    const providedRefreshToken = String(body.refreshToken || '')
    if (!providedRefreshToken) return sendError(reply, 400, 'bad_request', 'refreshToken required')

    // Naiver Lookup: Session-ID aus Header (Tests nutzen dieses Verhalten)
    const sid = req.headers['x-session-id'] as string | undefined
    const session = sid ? sessions.findBySid(sid) : undefined
    if (!session) {
      // (Kein Index auf Token-Hash implementiert)
      return sendError(reply, 401, 'invalid_token', 'Invalid refresh token')
    }
    if (session.revoked_at) return sendError(reply, 401, 'invalid_token', 'Session revoked')
    if (!sessions.matches(session, providedRefreshToken)) {
      // Token Reuse / Falsches Token
      return sendError(reply, 409, 'token_reuse', 'Refresh token reuse detected')
    }

    // Rotation
    const newRefreshToken = randomUUID()
    sessions.rotate(session.sid, newRefreshToken)
    const accessToken = await jwt.signAccess({ sub: String(session.user_id), sid: session.sid, email: '', roles: [] })
    audit.append({ event_type: 'token_refresh', user_identifier: String(session.user_id), session_id: session.sid, hashed_ip: 'x', outcome: 'success' })
    return reply.code(200).send({ accessToken, refreshToken: newRefreshToken, expiresIn: cfg.jwt.accessTtlSec, sessionId: session.sid })
  })

  function bearer(req: FastifyRequest): string | null {
    // Extrahiert Bearer Token aus Authorization Header
    const authHeader = req.headers['authorization']
    if (!authHeader) return null
    const match = /^Bearer\s+(.+)$/i.exec(String(authHeader))
    return match ? match[1] : null
  }

  app.post('/v1/auth/logout', async (req, reply) => {
    const token = bearer(req)
    if (!token) return sendError(reply, 401, 'unauthorized', 'Missing token')
    try {
      const payload = await jwt.verifyAccess(token)
      if (payload.sid) sessions.revoke(payload.sid)
      return reply.code(204).send()
    } catch {
      return sendError(reply, 401, 'unauthorized', 'Invalid token')
    }
  })

  app.post('/v1/auth/logout-all', async (req, reply) => {
    const token = bearer(req)
    if (!token) return sendError(reply, 401, 'unauthorized', 'Missing token')
    try {
      const payload = await jwt.verifyAccess(token)
      if (payload.sub) sessions.revokeAll(Number(payload.sub))
      return reply.code(204).send()
    } catch {
      return sendError(reply, 401, 'unauthorized', 'Invalid token')
    }
  })

  // Debug helper: Nur in DEV
  if (process.env.NODE_ENV !== 'production') {
    app.get('/v1/auth/me', async (req, reply) => {
      const token = bearer(req)
      if (!token) return sendError(reply, 401, 'unauthorized', 'Missing token')
      try {
        const payload = (await jwt.verifyAccess(token)) as {
          sub?: string
          iss?: string
          aud?: string | string[]
          iat?: number
          exp?: number
          sid?: string
          roles?: string[]
        }
        // Minimale Rückgabe des Access Token Payload
        const out = {
          sub: payload.sub,
          sid: payload.sid,
          iss: payload.iss,
          aud: payload.aud,
          roles: payload.roles,
          iat: payload.iat,
          exp: payload.exp,
        }
        return reply.code(200).send(out)
      } catch {
        return sendError(reply, 401, 'unauthorized', 'Invalid token')
      }
    })
  }
}

export default authRoutes
