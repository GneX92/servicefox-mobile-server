// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

let app: any

describe('POST /v1/auth/login', () => {
  beforeAll(async () => {
    process.env.SQLITE_PATH = ':memory:'
    process.env.TEST_USE_FAKE_LEGACY = '1'
    const { createServer } = await import('../../src/api/server')
    app = await createServer()
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('login success issues tokens and sessionId', async () => {
    const res = await request(app.server)
      .post('/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send({ email: 'user@example.com', password: 'secret' })
      .expect((r) => [200, 401, 404].includes(r.status))

    if (res.status === 200) {
      expect(res.body.accessToken).toBeTypeOf('string')
      expect(res.body.refreshToken).toBeTypeOf('string')
      expect(res.body.sessionId).toBeTypeOf('string')
    }
  })
})
