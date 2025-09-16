import { describe, expect, test } from 'vitest'
import { buildHealthPayload } from '../../src/lib/health'

describe('buildHealthPayload', () => {
  test('healthy returns minimal payload', () => {
    const p = buildHealthPayload('healthy')
    expect(p).toEqual({ status: 'healthy' })
  })

  test('starting returns minimal payload', () => {
    const p = buildHealthPayload('starting')
    expect(p).toEqual({ status: 'starting' })
  })

  test('unhealthy includes dependency names and ok flags only', () => {
    const p = buildHealthPayload('unhealthy')
    expect(p.status).toBe('unhealthy')
    expect(p.dependencies?.length).toBeGreaterThan(0)
    for (const d of p.dependencies ?? []) {
      expect(typeof d.name).toBe('string')
      expect(typeof d.ok).toBe('boolean')
      // Ensure no secret-ish fields
      expect((d as any).password).toBeUndefined()
      expect((d as any).token).toBeUndefined()
      expect((d as any).connectionString).toBeUndefined()
    }
  })
})
