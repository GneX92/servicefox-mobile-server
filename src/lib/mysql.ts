import mysql from 'mysql2/promise'
import { loadConfig } from './config.js'

let pool: mysql.Pool | null = null

export async function getMysqlPool(): Promise<mysql.Pool> {
  if (process.env.TEST_USE_FAKE_LEGACY === '1') {
    throw new Error('Fake legacy mode active; do not call real MySQL')
  }
  if (pool) return pool
  const cfg = loadConfig().legacyDb
  const sslOptions: mysql.SslOptions | undefined = cfg.ssl
    ? {
        rejectUnauthorized: cfg.sslRejectUnauthorized,
        // If CA path provided, load it lazily; leave undefined otherwise
        ca: cfg.sslCaPath ? await (await import('node:fs/promises')).readFile(cfg.sslCaPath, 'utf8') : undefined,
      }
    : undefined
  pool = mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
  ssl: sslOptions,
    waitForConnections: true,
    connectionLimit: 4,
    maxIdle: 4,
    idleTimeout: 60000,
  })
  return pool
}

export interface LegacyUser {
  id: number
  email: string
  passwort: string
  groupid: number
  freigeschaltet: number
}

export async function findLegacyUserByEmail(email: string): Promise<LegacyUser | null> {
  if (process.env.TEST_USE_FAKE_LEGACY === '1') {
    // fake user for integration tests
    if (email.toLowerCase() === 'user@example.com') {
      return {
        id: 1,
        email,
        // bcrypt hash for 'secret' with $2b$10
        passwort: '$2b$10$E3U9QxWmZ8UM8dM0N/XmX.brKQ9gPNNqFyn3f8Q7GmFhB7IYx0pYO',
        groupid: 9,
        freigeschaltet: 1,
      }
    }
    return null
  }
  const p = await getMysqlPool()
  const [rows] = await p.query<mysql.RowDataPacket[]>(
    'SELECT id, email, passwort, groupid, freigeschaltet FROM users WHERE email = ? LIMIT 1',
    [email]
  )
  if (!rows.length) return null
  const row = rows[0] as unknown as LegacyUser
  return row
}
