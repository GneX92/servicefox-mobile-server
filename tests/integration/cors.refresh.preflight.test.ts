import { describe, it, expect } from 'vitest'
import createServer from '../../src/api/server'
import request from 'supertest'

// Ensures that the refresh endpoint preflight (OPTIONS) allows custom X-Session-Id header
// which browsers will send when client code includes it on the actual POST.

describe('CORS preflight /v1/auth/refresh', () => {
  it('allows X-Session-Id header', async () => {
    const app = await createServer()
    const res = await request(app.server)
      .options('/v1/auth/refresh')
      .set('Origin', 'http://localhost:19006')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type, authorization, x-session-id')
    expect(res.status).toBe(204)
    // Access-Control-Allow-Headers should include x-session-id (case insensitive)
    const allow = (res.headers['access-control-allow-headers'] || '').toLowerCase()
    expect(allow).toContain('x-session-id')
  })
})
