import { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import JwtService from '../../services/jwt.service'
import AppointmentsService from '../../services/appointments.service'

const appointmentsRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const jwt = new JwtService()
  const svc = new AppointmentsService()

  function requireAuth(req: FastifyRequest, reply: FastifyReply) {
    const h = req.headers['authorization']
    const m = h && /^Bearer\s+(.+)$/i.exec(String(h))
    if (!m) {
      reply.code(401).send({ error: 'unauthorized', message: 'Missing token' })
      return null
    }
    return m[1]
  }

  app.get('/appointments', async (req, reply) => {
    const token = requireAuth(req, reply)
    if (!token) return
    try {
      const payload = await jwt.verifyAccess(token)
      const userId = Number(payload.sub)
      if (!Number.isFinite(userId) || userId <= 0) throw new Error('bad_sub')
      try {
        const data = await svc.list(userId)
        return reply.code(200).send({ appointments: data })
      } catch (err: unknown) {
        const e = err as { name?: string; code?: string | number; sql?: string; sqlState?: string; message?: string }
        req.log.warn({ msg: 'appointments_list_failed', errName: e.name, errCode: e.code, sqlState: e.sqlState })
        return reply
          .code(503)
          .send({ error: 'unavailable', message: 'Service temporarily unavailable. Please try again later.' + e.name + e.code + e.sqlState })
      }
    } catch {
      return reply.code(401).send({ error: 'unauthorized', message: 'Invalid token' })
    }
  })

  app.get('/appointments/:id', async (req, reply) => {
    const token = requireAuth(req, reply)
    if (!token) return
    let userId = 0
    try {
      const payload = await jwt.verifyAccess(token)
      userId = Number(payload.sub)
      if (!Number.isFinite(userId) || userId <= 0) throw new Error('bad_sub')
    } catch {
      return reply.code(401).send({ error: 'unauthorized', message: 'Invalid token' })
    }
  const idRaw = (req.params as { id: string }).id
    const id = Number(idRaw)
    if (!Number.isInteger(id) || id <= 0) {
      return reply.code(400).send({ error: 'bad_request', message: 'Invalid id' })
    }
    try {
      const appt = await svc.getById(userId, id)
      if (!appt) return reply.code(404).send({ error: 'not_found' })
      return reply.code(200).send(appt)
    } catch (err: unknown) {
      const e = err as { name?: string; code?: string | number; sql?: string; sqlState?: string; message?: string }
      req.log.warn({ msg: 'appointments_detail_failed', errName: e.name, errCode: e.code, sqlState: e.sqlState })
      return reply.code(503).send({ error: 'unavailable', message: 'Service temporarily unavailable. Please try again later.' })
    }
  })
}

export default appointmentsRoutes
