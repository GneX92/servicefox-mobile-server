// @ts-nocheck
import { beforeAll, describe, expect, test } from 'vitest'

describe('LockoutService', () => {
  beforeAll(() => {
    process.env.SQLITE_PATH = ':memory:'
  })

  test('engages after threshold and clears', async () => {
    const { default: LockoutService } = await import('../../src/services/lockout.service')
    const svc = new LockoutService()
    const email = 'user@example.com'
    const ip = '127.0.0.1'
    for (let i = 0; i < 20; i++) svc.recordFailure(email, ip)
    expect(svc.isLocked(email, ip)).toBe(true)
    svc.clear(email, ip)
    expect(svc.isLocked(email, ip)).toBe(false)
  })
})
