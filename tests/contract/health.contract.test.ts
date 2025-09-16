// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

// These tests intentionally import the server dynamically so they compile
// before the implementation exists. They will fail until server is implemented.

type AnyServer = any

let createServer: ((opts?: any) => Promise<AnyServer>) | undefined
let app: AnyServer | undefined

describe('GET /api/health — healthy', () => {
  beforeAll(async () => {
    const mod = await import('../../src/api/server').catch(() => null)
    expect(mod, 'Expected src/api/server to be implemented').toBeTruthy()
    createServer = (mod as any).createServer
    expect(createServer, 'Expected createServer export').toBeTypeOf('function')
    app = await (createServer as any)()
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('returns 200 and minimal healthy payload', async () => {
    const res = await request((app as any).server).get('/api/health').expect(200)
    expect(res.headers['content-type']).toContain('application/json')
    expect(res.body).toBeTypeOf('object')
    expect(res.body.status).toBe('healthy')
    // Ensure no obvious secret-looking fields
    expect(Object.keys(res.body)).not.toContain('password')
    expect(Object.keys(res.body)).not.toContain('token')
  })
})
