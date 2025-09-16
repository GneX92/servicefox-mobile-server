// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

type AnyServer = any

let createServer: ((opts?: any) => Promise<AnyServer>) | undefined
let app: AnyServer | undefined

describe('GET /api/health — unhealthy', () => {
  beforeAll(async () => {
    const mod = await import('../../src/api/server').catch(() => null)
    expect(mod, 'Expected src/api/server to be implemented').toBeTruthy()
    createServer = (mod as any).createServer
    expect(createServer, 'Expected createServer export').toBeTypeOf('function')
    app = await (createServer as any)({ forceUnhealthy: true })
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('returns 503 with minimal non-secret details', async () => {
    const res = await request((app as any).server).get('/api/health').expect(503)
    expect(res.headers['content-type']).toContain('application/json')
    expect(res.body.status).toBe('unhealthy')
    expect(res.body).not.toHaveProperty('password')
    expect(res.body).not.toHaveProperty('token')
    // Allow minimal details like dependency names and status booleans
    if (res.body.dependencies) {
      for (const dep of res.body.dependencies) {
        expect(dep).toHaveProperty('name')
        expect(dep).toHaveProperty('ok')
        expect(dep).not.toHaveProperty('connectionString')
        expect(dep).not.toHaveProperty('secret')
      }
    }
  })
})
