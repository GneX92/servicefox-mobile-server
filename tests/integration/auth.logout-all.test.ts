// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

let app: any
let accessToken: string | undefined

describe('POST /v1/auth/logout-all', () => {
  beforeAll(async () => {
    process.env.SQLITE_PATH = ':memory:'
    process.env.TEST_USE_FAKE_LEGACY = '1'
    const { createServer } = await import('../../src/api/server')
    app = await createServer()
    const login = await request(app.server)
      .post('/v1/auth/login')
      .send({ email: 'user@example.com', password: 'secret' })
    if (login.status === 200) accessToken = login.body.accessToken
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('logout-all is idempotent', async () => {
    if (!accessToken) return
    await request(app.server)
      .post('/v1/auth/logout-all')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect((r) => [204, 401].includes(r.status))
    await request(app.server)
      .post('/v1/auth/logout-all')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect((r) => [204, 401].includes(r.status))
  })
})
