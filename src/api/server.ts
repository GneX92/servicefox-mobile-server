import Fastify, { FastifyInstance, FastifyServerOptions } from 'fastify'
import type { TlsOptions } from 'tls'
import rateLimit from '@fastify/rate-limit'
import { loadConfig } from '../lib/config.js'
import healthRoutes from './routes/health.js'
import authRoutes from './routes/auth.js'
import appointmentsRoutes from './routes/appointments.js'
import pushRoutes from './routes/push.js'
import cors from '@fastify/cors'
import ServiceEinsatzPollerService from '../services/serviceeinsatz-poller.service.js'

export type StartupState = 'starting' | 'healthy'

export interface CreateServerOptions {
  startupState?: StartupState
  forceUnhealthy?: boolean
  // Optional TLS options. If provided, server is created as HTTPS.
  tls?: {
    // paths to files or raw values
    key?: string | Buffer
    cert?: string | Buffer
    pfx?: string | Buffer
    passphrase?: string
  }
}

export async function createServer(opts: CreateServerOptions = {
  tls: {
    key: "C:\\cert\\key.pem",
    cert: "C:\\cert\\certificate.pem",
  }
}): Promise<FastifyInstance> {
  // Build Fastify options and include https if TLS options provided
  const fastifyOptions: FastifyServerOptions & { https?: TlsOptions } = {
    logger: { level: process.env.LOG_LEVEL || 'info' },
    genReqId: () => `req-${Math.random().toString(36).slice(2, 10)}`,
  }

  // If TLS was provided, try to load files if paths are given
  if (opts.tls) {
    const fs = await import('fs')
  const tls: Partial<TlsOptions> = {}
    if (opts.tls.key) {
      tls.key = typeof opts.tls.key === 'string' && fs.existsSync(opts.tls.key)
        ? fs.readFileSync(opts.tls.key)
        : opts.tls.key
    }
    if (opts.tls.cert) {
      tls.cert = typeof opts.tls.cert === 'string' && fs.existsSync(opts.tls.cert)
        ? fs.readFileSync(opts.tls.cert)
        : opts.tls.cert
    }
    if (opts.tls.pfx) {
      tls.pfx = typeof opts.tls.pfx === 'string' && fs.existsSync(opts.tls.pfx)
        ? fs.readFileSync(opts.tls.pfx)
        : opts.tls.pfx
    }
    if (opts.tls.passphrase) tls.passphrase = opts.tls.passphrase

    fastifyOptions.https = tls as TlsOptions
  }

  const app = Fastify(fastifyOptions)

  let state: StartupState = opts.startupState ?? 'healthy'

  // Correlation ID header + graceful shutdown hooks
  app.addHook('onRequest', async (req, reply) => {
    // Fastify sets req.id from genReqId
    reply.header('x-correlation-id', String(req.id))
  })
  
  // Graceful shutdown hooks
  app.addHook('onClose', async () => {
    // cleanup wenn nötig
  })

  await app.register(healthRoutes, {
    getState: () => state,
    forceUnhealthy: !!opts.forceUnhealthy,
  })

  // CORS: allow Authorization + custom session header used by refresh endpoint
  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    // Include X-Session-Id so browser preflight for /v1/auth/refresh succeeds.
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Session-Id'],
    exposedHeaders: ['X-Correlation-Id'],
    credentials: false,
  })

  // Rate limit
  const cfg = loadConfig()
  await app.register(rateLimit, {
    max: cfg.rateLimitRpm,
    timeWindow: '1 minute',
    addHeaders: {     
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
    },
  })

  await app.register(authRoutes)
  await app.register(appointmentsRoutes)
  await app.register(pushRoutes)

  // Background poller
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
