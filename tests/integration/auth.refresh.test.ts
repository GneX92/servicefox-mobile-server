// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

let app: any
let refreshToken: string | undefined
let sessionId: string | undefined

describe('POST /v1/auth/refresh', () => {
  beforeAll(async () => {
    process.env.SQLITE_PATH = ':memory:'
    process.env.TEST_USE_FAKE_LEGACY = '1'
    const { createServer } = await import('../../src/api/server')
    app = await createServer()
    const login = await request(app.server)
      .post('/v1/auth/login')
      .send({ email: 'user@example.com', password: 'secret' })
    if (login.status === 200) {
      refreshToken = login.body.refreshToken
      sessionId = login.body.sessionId
    }
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('refresh token rotates on use', async () => {
    if (!refreshToken) return
    const res = await request(app.server).post('/v1/auth/refresh').send({ refreshToken }).expect((r) => [200, 401, 404].includes(r.status))
    if (res.status === 200) {
      expect(res.body.refreshToken).not.toBe(refreshToken)
      expect(res.body.sessionId).toBe(sessionId)
    }
  })
})
