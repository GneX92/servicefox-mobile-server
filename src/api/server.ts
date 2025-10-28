import Fastify, { FastifyInstance, FastifyServerOptions } from 'fastify'
import type { TlsOptions } from 'tls'
import { constants as tlsConstants } from 'crypto'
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
    ca?: string | Buffer | Array<string | Buffer>
    passphrase?: string
  }
}

export async function createServer(opts: CreateServerOptions = {}): Promise<FastifyInstance> {
  // Build Fastify options and include https if TLS options provided
  const fastifyOptions: FastifyServerOptions & { https?: TlsOptions } = {
    logger: { level: process.env.LOG_LEVEL || 'info' },
    genReqId: () => `req-${Math.random().toString(36).slice(2, 10)}`,
  }

  // If TLS was provided, try to load files if paths are given
  if (opts.tls) {
    const fs = await import('fs')

    const loadMaybeFile = <T extends string | Buffer | undefined>(value: T): T | Buffer => {
      if (typeof value === 'string' && fs.existsSync(value)) {
        return fs.readFileSync(value)
      }
      return value as T
    }

    const tls: Partial<TlsOptions> = {}

    if (opts.tls.key) tls.key = loadMaybeFile(opts.tls.key)
    if (opts.tls.cert) tls.cert = loadMaybeFile(opts.tls.cert)
    if (opts.tls.pfx) tls.pfx = loadMaybeFile(opts.tls.pfx)
    if (opts.tls.passphrase) tls.passphrase = opts.tls.passphrase

    if (opts.tls.ca) {
      const toArray: Array<string | Buffer> = Array.isArray(opts.tls.ca) ? opts.tls.ca : [opts.tls.ca]
      tls.ca = toArray.map((entry: string | Buffer) => loadMaybeFile(entry))
    }

    const secureDefaults: Partial<TlsOptions> = {
      minVersion: 'TLSv1.3',
      honorCipherOrder: true,
      requestCert: false,
    }

    const secureFlags: number[] = []
    if (typeof tlsConstants.SSL_OP_NO_RENEGOTIATION === 'number') secureFlags.push(tlsConstants.SSL_OP_NO_RENEGOTIATION)
    if (typeof tlsConstants.SSL_OP_NO_TICKET === 'number') secureFlags.push(tlsConstants.SSL_OP_NO_TICKET)
    if (secureFlags.length) {
      secureDefaults.secureOptions = secureFlags.reduce((acc, flag) => acc | flag, 0)
    }

    const cipherSuites = [
      'TLS_AES_256_GCM_SHA384',
      'TLS_AES_128_GCM_SHA256',
      'TLS_CHACHA20_POLY1305_SHA256',
      'ECDHE-ECDSA-AES256-GCM-SHA384',
      'ECDHE-RSA-AES256-GCM-SHA384',
      'ECDHE-ECDSA-AES128-GCM-SHA256',
      'ECDHE-RSA-AES128-GCM-SHA256',
    ]
    secureDefaults.ciphers = cipherSuites.join(':')

    fastifyOptions.https = {
      ...secureDefaults,
      ...tls,
      secureOptions: ((secureDefaults.secureOptions as number | undefined) ?? 0) | ((tls.secureOptions as number | undefined) ?? 0),
    } as TlsOptions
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
