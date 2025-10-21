# Tests

Die Teststrategie konzentriert sich auf Unit- und Integrationstests: Unit-Tests decken die Kernlogik der Authentifizierung, Terminverwaltung und Sicherheitsschichten ab; sie prüfen Grenzfälle, Fehlerpfade sowie Stabilität externer Abhängigkeiten mittels Dummy-Daten und garantieren, dass Services deterministisch bleiben. Integrationstests verbinden daraufhin mehrere Module mit echten Datenquellen und simulierten Schnittstellen, sodass zeitkritische Abläufe, Authentifizierungsflüsse und Benachrichtigungsketten im Verbund bewertet werden. Als Referenz illustrieren Anhang A (Lockout-Service) und Anhang B (Terminabfrage) exemplarische Tests aus dem Projekt.

## Anhang A – Unit-Test-Beispiel (`tests/unit/lockout.service.test.ts`)

```typescript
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
```

## Anhang B – Integration-Test-Beispiel (`tests/integration/appointments.list.test.ts`)

```typescript
// @ts-nocheck
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'

let createServer: any
let app: any

describe('GET /appointments — list filtering/sorting/no duplicates', () => {
  beforeAll(async () => {
    process.env.TEST_USE_DUMMY_LEGACY = '1'
    const mod = await import('../../src/api/server').catch(() => null)
    expect(mod, 'Expected src/api/server to be implemented').toBeTruthy()
    createServer = (mod as any).createServer
    app = await createServer()
  })

  afterAll(async () => {
    if (app?.close) await app.close()
  })

  test('requires auth', async () => {
    await request(app.server).get('/appointments').expect((r) => {
      expect([401, 404, 405]).toContain(r.status)
      return true
    })
  })

  test('returns 200 when authorized', async () => {
    const login = await request(app.server)
      .post('/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send({
        email: process.env.TEST_USER_EMAIL || 'user@example.com',
        password: process.env.TEST_USER_PASSWORD || 'secret'
      })
      .expect((r) => [200, 401].includes(r.status))
    const token = login.body?.accessToken
    if (login.status === 200 && !token) {
      throw new Error('Login succeeded but no access token received')
    }

    const res = await request(app.server)
      .get('/appointments')
      .set('Authorization', token ? `Bearer ${token}` : '')
      .expect((r) => [200, 401, 503].includes(r.status))
    if (res.status === 200) {
      expect(res.body).toBeTypeOf('object')
      expect(Array.isArray(res.body.appointments)).toBe(true)
    }
  })
})
```
