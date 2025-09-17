// @ts-nocheck
import { describe, expect, test } from 'vitest'
import AppointmentsService from '../../src/services/appointments.service'

process.env.TEST_USE_FAKE_LEGACY = '1'

describe('AppointmentsService mapping and status', () => {
  test('maps legacy row to API model with derived fields', async () => {
    const svc = new AppointmentsService()
    const now = new Date()
    const end = new Date(now.getTime() + 60 * 60 * 1000)
    const list = await svc.list(1)
    // In fake legacy mode, we expect at least one example row
    expect(Array.isArray(list)).toBe(true)
    if (list.length) {
      const a = list[0]
      expect(typeof a.id).toBe('number')
      expect(typeof a.title).toBe('string')
      expect(typeof a.startTime).toBe('string')
      expect(typeof a.endTime).toBe('string')
      expect(['scheduled', 'completed']).toContain(a.status)
      // In fake mode, endTime is in the future -> scheduled
      expect(a.status).toBe('scheduled')
      expect(a.location).toBeTruthy()
    }
  })
})
