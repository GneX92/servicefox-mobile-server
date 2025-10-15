import { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import JwtService from '../../services/jwt.service.js'
import AppointmentsService from '../../services/appointments.service.js'

// Kurzer, nicht exportierter Typ zur besseren Lesbarkeit von Fehlerlogs
interface DbLikeError {
  name?: string
  code?: string | number
  sql?: string
  sqlState?: string
  message?: string
}

const appointmentsRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const jwtService = new JwtService()
  const appointmentsService = new AppointmentsService()

  // Extrahiert das Bearer Token oder sendet 401 (fehlendes Token)
  function extractBearerToken(req: FastifyRequest, reply: FastifyReply): string | null {
    const authHeader = req.headers['authorization']
    const match = authHeader && /^Bearer\s+(.+)$/i.exec(String(authHeader))
    if (!match) {
      reply.code(401).send({ error: 'unauthorized', message: 'Missing token' })
      return null
    }
    return match[1]
  }

  // Verifiziert Access Token und liefert numerische UserId, sonst 401 Invalid token
  async function verifyUserIdFromToken(token: string, reply: FastifyReply): Promise<number | null> {
    try {
      const payload = await jwtService.verifyAccess(token)
      const userId = Number(payload.sub)
      if (!Number.isFinite(userId) || userId <= 0) throw new Error('bad_sub')
      return userId
    } catch {
      reply.code(401).send({ error: 'unauthorized', message: 'Invalid token' })
      return null
    }
  }

  // GET /appointments – Liste für authentifizierten Benutzer
  app.get('/appointments', async (req, reply) => {
    const token = extractBearerToken(req, reply)
    if (!token) return

    const userId = await verifyUserIdFromToken(token, reply)
    if (!userId) return

    try {
      const list = await appointmentsService.list(userId)
      return reply.code(200).send({ appointments: list })
    } catch (err: unknown) {
      const e = err as DbLikeError
      req.log.warn({ msg: 'appointments_list_failed', errName: e.name, errCode: e.code, sqlState: e.sqlState })
      return reply
        .code(503)
        .send({ error: 'unavailable', message: 'Service temporarily unavailable. Please try again later.' })
    }
  })

  // GET /appointments/:id – Detail eines Termins
  app.get('/appointments/:id', async (req, reply) => {
    const token = extractBearerToken(req, reply)
    if (!token) return

    const userId = await verifyUserIdFromToken(token, reply)
    if (!userId) return

    const rawId = (req.params as { id: string }).id
    const appointmentId = Number(rawId)
    if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
      return reply.code(400).send({ error: 'bad_request', message: 'Invalid id' })
    }

    try {
      const appointment = await appointmentsService.getById(userId, appointmentId)
      if (!appointment) return reply.code(404).send({ error: 'not_found' })
      return reply.code(200).send(appointment)
    } catch (err: unknown) {
      const e = err as DbLikeError
      req.log.warn({ msg: 'appointments_detail_failed', errName: e.name, errCode: e.code, sqlState: e.sqlState })
      return reply
        .code(503)
        .send({ error: 'unavailable', message: 'Service temporarily unavailable. Please try again later.' })
    }
  })
}

export default appointmentsRoutes
