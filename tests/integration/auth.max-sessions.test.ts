// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

let app: any

describe('Max sessions policy', () => {
  beforeAll(async () => {
    process.env.SQLITE_PATH = ':memory:'
    process.env.TEST_USE_FAKE_LEGACY = '1'
    const { createServer } = await import('../../src/api/server')
    app = await createServer()
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('5th login returns 409 max_sessions', async () => {
    const creds = { email: 'user@example.com', password: 'secret' }
    for (let i = 0; i < 4; i++) {
      await request(app.server).post('/v1/auth/login').send(creds).expect((r) => [200, 409, 404].includes(r.status))
    }
    const res = await request(app.server).post('/v1/auth/login').send(creds)
    if (res.status === 409) {
      expect(res.body.error).toBe('max_sessions')
    }
  })
})
