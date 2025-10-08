// @ts-nocheck
import { describe, test, expect } from 'vitest'

// Helper to build a syntactically valid Expo push token
function makeToken(suffix: string = 'aaaaaaaaaaaaaaaaaaaaaa') {
  return `ExponentPushToken[${suffix}]`
}

describe('PushService', () => {
  test('rejects invalid token', async () => {
    process.env.SQLITE_PATH = ':memory:'
    const { default: PushService } = await import('../../src/services/push.service')
    const svc = new PushService()
    expect(() => svc.storeToken({ userId: 1, token: 'not-a-valid-token' })).toThrowError(/invalid_expo_token/)
  })

  test('stores valid token and can query registration', async () => {
    process.env.SQLITE_PATH = ':memory:'
    const { default: PushService } = await import('../../src/services/push.service')
    const svc = new PushService()
    const token = makeToken()
    svc.storeToken({ userId: 42, token })
    expect(svc.isTokenRegistered(token)).toBe(true)
    expect(svc.listActiveTokens(42)).toContain(token)
  })

  test('upserts token to new userId', async () => {
    process.env.SQLITE_PATH = ':memory:'
    const { default: PushService } = await import('../../src/services/push.service')
    const svc = new PushService()
    const token = makeToken('bbbbbbbbbbbbbbbbbbbbbb')
    svc.storeToken({ userId: 1, token })
    expect(svc.listActiveTokens(1)).toContain(token)
    // Re-store with different user
    svc.storeToken({ userId: 2, token, platform: 'ios' })
    expect(svc.listActiveTokens(1)).not.toContain(token)
    expect(svc.listActiveTokens(2)).toContain(token)
  })

  test('revokes single token', async () => {
    process.env.SQLITE_PATH = ':memory:'
    const { default: PushService } = await import('../../src/services/push.service')
    const svc = new PushService()
    const token = makeToken('cccccccccccccccccccccc')
    svc.storeToken({ userId: 7, token })
    expect(svc.isTokenRegistered(token)).toBe(true)
    svc.revokeToken(7, token)
    expect(svc.isTokenRegistered(token)).toBe(false)
    expect(svc.listActiveTokens(7)).not.toContain(token)
  })

  test('revokes all tokens and returns count', async () => {
    process.env.SQLITE_PATH = ':memory:'
    const { default: PushService } = await import('../../src/services/push.service')
    const svc = new PushService()
    const t1 = makeToken('dddddddddddddddddddddd')
    const t2 = makeToken('eeeeeeeeeeeeeeeeeeeeee')
    svc.storeToken({ userId: 9, token: t1 })
    svc.storeToken({ userId: 9, token: t2 })
    const count = svc.revokeAllTokens(9)
    expect(count).toBeGreaterThanOrEqual(2) // both should be revoked
    expect(svc.listActiveTokens(9)).toHaveLength(0)
  })

  test('sendToUser returns dryRun when push disabled', async () => {
    process.env.SQLITE_PATH = ':memory:'
    process.env.PUSH_ENABLED = '0'
    const { default: PushService } = await import('../../src/services/push.service')
    const svc = new PushService()
    const token = makeToken('ffffffffffffffffffffff')
    svc.storeToken({ userId: 5, token })
    const res = await svc.sendToUser(5, { sound: 'default', body: 'Hello' })
    expect(res.dryRun).toBe(true)
    expect(res.tickets).toHaveLength(0)
    delete process.env.PUSH_ENABLED
  })

  test('sendToUser returns dryRun when no tokens', async () => {
    process.env.SQLITE_PATH = ':memory:'
    process.env.PUSH_ENABLED = '1'
    const { default: PushService } = await import('../../src/services/push.service')
    const svc = new PushService()
    const res = await svc.sendToUser(1234, { body: 'Nothing' })
    expect(res.dryRun).toBe(true)
    expect(res.tickets).toHaveLength(0)
    delete process.env.PUSH_ENABLED
  })

  test('sendToUser (dry run mode) with token returns tickets array (no dryRun property)', async () => {
    process.env.SQLITE_PATH = ':memory:'
    process.env.PUSH_ENABLED = '1'
    process.env.PUSH_DRY_RUN = '1'
    const { default: PushService } = await import('../../src/services/push.service')
    const svc = new PushService()
    const token = makeToken('gggggggggggggggggggggg')
    svc.storeToken({ userId: 99, token })
    const res: any = await svc.sendToUser(99, { body: 'Test', title: 'T' })
    expect(res.dryRun).toBeUndefined()
    expect(res.tickets).toHaveLength(0)
    expect(res.count).toBe(0)
    delete process.env.PUSH_ENABLED
    delete process.env.PUSH_DRY_RUN
  })

  test('send filters out invalid tokens and returns empty result', async () => {
    process.env.SQLITE_PATH = ':memory:'
    process.env.PUSH_ENABLED = '1'
    process.env.PUSH_DRY_RUN = '1'
    const { default: PushService } = await import('../../src/services/push.service')
    const svc = new PushService()
    const res = await svc.send(['totally-bad-token'], { body: 'X' })
    expect(res.count).toBe(0)
    expect(res.tickets).toHaveLength(0)
    delete process.env.PUSH_ENABLED
    delete process.env.PUSH_DRY_RUN
  })
})
