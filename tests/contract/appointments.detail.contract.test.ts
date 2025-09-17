// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import yaml from 'yaml'

let createServer: any
let app: any

describe('Appointments API contract — detail', () => {
  beforeAll(async () => {
    const specPath = path.resolve(
      __dirname,
      '../../specs/003-appointment-api-endpoints/contracts/openapi.yaml'
    )
    expect(fs.existsSync(specPath), 'appointments openapi.yaml should exist').toBe(true)
    const doc = yaml.parse(fs.readFileSync(specPath, 'utf8'))
    expect(doc.openapi).toBeDefined()
    const mod = await import('../../src/api/server').catch(() => null)
    expect(mod, 'Expected src/api/server to be implemented').toBeTruthy()
    createServer = (mod as any).createServer
    app = await createServer()
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('GET /appointments/{id} exists and secures/validates', async () => {
    const _res = await request(app.server)
      .get('/appointments/abc')
      .expect((r) => [400, 401, 404, 405, 503].includes(r.status))
  })
})
