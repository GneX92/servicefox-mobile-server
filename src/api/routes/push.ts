import { FastifyInstance, FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'
import JwtService from '../../services/jwt.service'
import PushService from '../../services/push.service'
import { loadConfig } from '../../lib/config'

interface RegisterBody {
  token?: string
  platform?: string
  deviceId?: string
}

interface SendBody {
  title?: string
  body?: string
  priority?: 'default' | 'normal' | 'high'
}

const pushRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const jwt = new JwtService()
  const push = new PushService()

  function bearer(req: FastifyRequest, reply: FastifyReply) {
    const h = req.headers['authorization']
    const m = h && /^Bearer\s+(.+)$/i.exec(String(h))
    if (!m) {
      reply.code(401).send({ error: 'unauthorized', message: 'Missing token' })
      return null
    }
    return m[1]
  }

  async function requireUserId(token: string | null, reply: FastifyReply): Promise<number | null> {
    if (!token) return null
    try {
      const payload = await jwt.verifyAccess(token)
      const uid = Number(payload.sub)
      if (!Number.isFinite(uid) || uid <= 0) throw new Error('bad_sub')
      return uid
    } catch {
      reply.code(401).send({ error: 'unauthorized', message: 'Invalid token' })
      return null
    }
  }

  app.post('/push/register', async (req, reply) => {
    const token = bearer(req, reply)
    const userId = await requireUserId(token, reply)
    if (!userId) return
    const body = (req.body || {}) as RegisterBody
    if (!body.token) return reply.code(400).send({ error: 'bad_request', message: 'token required' })
    try {
      push.storeToken({ userId, token: body.token, platform: body.platform, deviceId: body.deviceId })
      return reply.code(204).send()
    } catch {
      return reply.code(400).send({ error: 'invalid_token' })
    }
  })

  app.delete('/push/register', async (req, reply) => {
    const token = bearer(req, reply)
    const userId = await requireUserId(token, reply)
    if (!userId) return
    const body = (req.body || {}) as { token?: string }
    if (!body.token) return reply.code(400).send({ error: 'bad_request', message: 'token required' })
    push.revokeToken(userId, body.token)
    return reply.code(204).send()
  })

  // Simple user self-test endpoint; in production you might restrict or remove
  app.post('/push/send', async (req, reply) => {
    const token = bearer(req, reply)
    const userId = await requireUserId(token, reply)
    if (!userId) return
    const body = (req.body || {}) as SendBody
    const result = await push.sendToUser(userId, {
      sound: 'default',
      title: body.title || 'Test',
      body: body.body || 'Test notification',
      priority: body.priority || 'default',
    })
    const cfg = loadConfig()
    const sent = 'count' in result ? result.count : 0
    const dryRun = 'dryRun' in result ? result.dryRun : !cfg.push.enabled
    return reply.code(200).send({ sent, dryRun })
  })
}

export default pushRoutes
