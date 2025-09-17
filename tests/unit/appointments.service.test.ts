// @ts-nocheck
import { describe, expect, test, beforeEach, afterEach } from 'vitest'
import AppointmentsService from '../../src/services/appointments.service'

describe('AppointmentsService mapping and status', () => {
  beforeEach(() => {
    process.env.TEST_USE_FAKE_LEGACY = '1'
  })

  afterEach(() => {
    delete process.env.TEST_USE_FAKE_LEGACY
  })

  test('maps legacy row to API model with derived fields', async () => {
    const svc = new AppointmentsService()
    const list = await svc.list(1)
    // In fake legacy mode, we expect at least one example row
    expect(Array.isArray(list)).toBe(true)
    expect(list.length).toBeGreaterThan(0)
    const a = list[0]
    expect(typeof a.id).toBe('number')
    expect(typeof a.title).toBe('string')
    expect(typeof a.startTime).toBe('string')
    expect(typeof a.endTime).toBe('string')
    // In fake mode, endTime is in the future -> scheduled
    expect(a.status).toBe('scheduled')
    expect(a.location).toBeTruthy()
    
  })
})
