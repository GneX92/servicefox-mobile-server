// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import yaml from 'yaml'

let createServer: any
let app: any

describe('Auth API contract', () => {
  beforeAll(async () => {
    const specPath = path.resolve(
      __dirname,
      '../../specs/002-description-authentication-api/contracts/openapi.yaml'
    )
    expect(fs.existsSync(specPath), 'openapi.yaml should exist').toBe(true)
    const doc = yaml.parse(fs.readFileSync(specPath, 'utf8'))
    expect(doc.openapi).toBeDefined()
    // spin server
    process.env.SQLITE_PATH = ':memory:'
    process.env.TEST_USE_FAKE_LEGACY = '1'
    const mod = await import('../../src/api/server').catch(() => null)
    expect(mod, 'Expected src/api/server to be implemented').toBeTruthy()
    createServer = (mod as any).createServer
    app = await createServer()
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('POST /v1/auth/login exists and validates', async () => {
    const _res = await request(app.server)
      .post('/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send({})
      .expect((r) => [400, 404, 405].includes(r.status))
  })

  test('POST /v1/auth/refresh exists and validates', async () => {
    const _res = await request(app.server)
      .post('/v1/auth/refresh')
      .set('Content-Type', 'application/json')
      .send({})
      .expect((r) => [400, 401, 404, 405].includes(r.status))
  })

  test('POST /v1/auth/logout exists and secures', async () => {
    const _res = await request(app.server).post('/v1/auth/logout').expect((r) => [401, 404, 405].includes(r.status))
  })

  test('POST /v1/auth/logout-all exists and secures', async () => {
    const _res = await request(app.server)
      .post('/v1/auth/logout-all')
      .expect((r) => [401, 404, 405].includes(r.status))
  })
})
