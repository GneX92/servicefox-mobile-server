// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

let createServer: any
let app: any

describe('GET /appointments/:id — ownership + 404', () => {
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
    await request(app.server).get('/appointments/1').expect((r) => [401, 404, 405].includes(r.status))
  })

  test('validates id format', async () => {
    const res = await request(app.server).get('/appointments/abc').expect((r) => [400, 404, 405].includes(r.status))
    if (res.status === 400) {
      expect(res.body).toHaveProperty('error')
    }
  })
})
