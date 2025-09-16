import Fastify, { FastifyInstance } from 'fastify'
import healthRoutes from './routes/health'

export type StartupState = 'starting' | 'healthy'

export interface CreateServerOptions {
  startupState?: StartupState
  forceUnhealthy?: boolean
}

export async function createServer(opts: CreateServerOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL || 'info' },
    genReqId: () => `req-${Math.random().toString(36).slice(2, 10)}`,
  })

  let state: StartupState = opts.startupState ?? 'healthy'

  // Correlation ID header + graceful shutdown hooks
  app.addHook('onRequest', async (req, reply) => {
    // Fastify sets req.id from genReqId
    reply.header('x-correlation-id', String(req.id))
  })
  
  // Graceful shutdown hooks
  app.addHook('onClose', async () => {
    // Place for cleanup when needed
  })

  await app.register(healthRoutes, {
    getState: () => state,
    forceUnhealthy: !!opts.forceUnhealthy,
  })

  // Simulate startup transition if starting
  if (state === 'starting') {
    // After a short delay, transition to healthy; tests that start in starting state
    // will still see 503 on initial call.
    setTimeout(() => {
      state = 'healthy'
    }, 500)
  }

  await app.ready()

  return app
}

export default createServer
