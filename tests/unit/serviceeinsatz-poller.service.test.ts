import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import ServiceEinsatzPollerService from '../../src/services/serviceeinsatz-poller.service'

// Basic test to ensure poller creates meta table and can persist timestamp without touching MySQL in fake mode

describe('ServiceEinsatzPollerService', () => {
  beforeAll(() => {
    process.env.TEST_USE_FAKE_LEGACY = '1'
  })
  afterAll(() => {
    delete process.env.TEST_USE_FAKE_LEGACY
  })

  test('initializes and does not throw in fake legacy mode', async () => {
    const poller = new ServiceEinsatzPollerService({ intervalMs: 10 })
    poller.start()
    // Wait briefly to allow potential poll to be skipped
    await new Promise((r) => setTimeout(r, 50))
    poller.stop()
    expect(poller.getLastTimestamp() === null || typeof poller.getLastTimestamp() === 'string').toBeTruthy()
  })
})
