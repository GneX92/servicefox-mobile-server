// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

type AnyServer = any

let createServer: ((opts?: any) => Promise<AnyServer>) | undefined
let app: AnyServer | undefined

describe('GET /api/health — starting', () => {
  beforeAll(async () => {
    const mod = await import('../../src/api/server').catch(() => null)
    expect(mod, 'Expected src/api/server to be implemented').toBeTruthy()
    createServer = (mod as any).createServer
    expect(createServer, 'Expected createServer export').toBeTypeOf('function')
    app = await (createServer as any)({ startupState: 'starting' })
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('returns 503 with minimal starting payload', async () => {
    const res = await request((app as any).server).get('/api/health').expect(503)
    expect(res.headers['content-type']).toContain('application/json')
    expect(res.body).toMatchObject({ status: 'starting' })
  })
})
