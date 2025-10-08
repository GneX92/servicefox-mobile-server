import Fastify, { FastifyInstance } from 'fastify'
import rateLimit from '@fastify/rate-limit'
import { loadConfig } from '../lib/config'
import healthRoutes from './routes/health'
import authRoutes from './routes/auth'
import appointmentsRoutes from './routes/appointments'
import pushRoutes from './routes/push'
import cors from '@fastify/cors'
import ServiceEinsatzPollerService from '../services/serviceeinsatz-poller.service'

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

  await app.register(cors, {
  origin: true, // reflect request origin in dev
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: false, // set true only if you use cookies
});

  // Rate limit
  const cfg = loadConfig()
  await app.register(rateLimit, {
    max: cfg.rateLimitRpm,
    timeWindow: '1 minute',
    addHeaders: {
      // similar to common rate limiting headers
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
    },
  })

  await app.register(authRoutes)
  await app.register(appointmentsRoutes)
  await app.register(pushRoutes)

  // Background poller: serviceeinsatz table delta detection
  const poller = new ServiceEinsatzPollerService()
  poller.start()
  app.log.info({ lastTs: poller.getLastTimestamp() }, 'serviceeinsatz poller initialized')

  app.addHook('onClose', async () => {
    poller.stop()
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
