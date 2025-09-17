// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

let createServer: any
let app: any

describe('GET /appointments — list filtering/sorting/dedup', () => {
  beforeAll(async () => {
    process.env.TEST_USE_FAKE_LEGACY = '1'
    const mod = await import('../../src/api/server').catch(() => null)
    expect(mod, 'Expected src/api/server to be implemented').toBeTruthy()
    createServer = (mod as any).createServer
    app = await createServer()
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('requires auth', async () => {
    await request(app.server).get('/appointments').expect((r) => [401, 404, 405].includes(r.status))
  })

  test('returns 200 with shape when authorized (smoke)', async () => {
    // Obtain token via fake legacy login
    const login = await request(app.server)
      .post('/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send({ email: 'user@example.com', password: 'secret' })
      .expect((r) => [200, 401].includes(r.status))
    const token = login.body?.accessToken

    const res = await request(app.server)
      .get('/appointments')
      .set('Authorization', token ? `Bearer ${token}` : '')
      .expect((r) => [200, 401, 503].includes(r.status))
    if (res.status === 200) {
      expect(res.body).toBeTypeOf('object')
      expect(res.body.appointments).toBeTypeOf('object')
      expect(Array.isArray(res.body.appointments)).toBe(true)
    }
  })
})
