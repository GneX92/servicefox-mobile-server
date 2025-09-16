// @ts-nocheck
import { describe, expect, test } from 'vitest'
import bcrypt from 'bcrypt'

describe('PasswordService', () => {
  test('normalizes $2y$ to $2b$', async () => {
    const { PasswordService } = await import('../../src/services/password.service')
    const hash = await bcrypt.hash('secret', 10)
    const legacy = hash.replace('$2b$', '$2y$')
    expect(PasswordService.normalize(legacy).startsWith('$2b$')).toBe(true)
    const ok = await PasswordService.verify('secret', legacy)
    expect(ok).toBe(true)
  })
})
