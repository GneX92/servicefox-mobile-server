// @ts-nocheck
import { describe, expect, test, beforeAll } from 'vitest'

describe('JwtService', () => {
  beforeAll(() => {
    process.env.JWT_PRIVATE_KEY = 'test-secret'
    process.env.JWT_ISS = 'servicefox'
    process.env.JWT_AUD = 'servicefox-mobile'
  })

  test('signs and verifies access tokens', async () => {
    const { default: JwtService } = await import('../../src/services/jwt.service')
    const svc = new JwtService()
    const token = await svc.signAccess({ sub: '1', sid: 'sid-123', email: 'user@example.com', roles: ['technicians'] })
    expect(typeof token).toBe('string')
    const payload: any = await svc.verifyAccess(token)
    expect(payload.sid).toBe('sid-123')
    expect(payload.iss).toBe('servicefox')
    expect(payload.aud).toBe('servicefox-mobile')
  })
})
