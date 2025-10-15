import { FastifyInstance, FastifyPluginAsync } from 'fastify'
import { buildHealthPayload } from '../../lib/health.js'

interface HealthPluginOptions {
  getState: () => 'starting' | 'healthy'
  forceUnhealthy?: boolean
}

const healthRoutes: FastifyPluginAsync<HealthPluginOptions> = async (
  app: FastifyInstance,
  opts: HealthPluginOptions
) => {
  app.get('/api/health', async (req, reply) => {
    const startupState = opts.getState()
    const forced = !!opts.forceUnhealthy

    if (startupState === 'starting') {
      const payload = buildHealthPayload('starting')
      return reply.code(503).type('application/json').send(payload)
    }

    if (forced) {
      const payload = buildHealthPayload('unhealthy')
      return reply.code(503).type('application/json').send(payload)
    }

    const payload = buildHealthPayload('healthy')
    return reply.code(200).type('application/json').send(payload)
  })
}

export default healthRoutes
