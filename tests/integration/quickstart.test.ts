// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

type AnyServer = any

let createServer: ((opts?: any) => Promise<AnyServer>) | undefined
let app: AnyServer | undefined

describe('Quickstart smoke test', () => {
  beforeAll(async () => {
    const mod = await import('../src/api/server').catch(() => null)
    // When running from tests/integration, climb up to src
    const resolved = mod ?? (await import('../../src/api/server').catch(() => null))
    expect(resolved, 'Expected src/api/server to be implemented').toBeTruthy()
    createServer = (resolved as any).createServer
    expect(createServer, 'Expected createServer export').toBeTypeOf('function')
    app = await (createServer as any)()
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('server starts and health is healthy', async () => {
    const res = await request((app as any).server).get('/api/health').expect(200)
    expect(res.body.status).toBe('healthy')
  })
})
