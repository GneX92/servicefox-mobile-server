import { getSqlite } from '../lib/sqlite.js'
import { loadConfig } from '../lib/config.js'
import crypto from 'node:crypto'

export interface FailedCounter {
  id?: number
  email: string
  ip_hash: string
  window_start: string
  attempts: number
  locked_until?: string | null
}

export class FailedLoginCounterModel {
  private db: ReturnType<typeof getSqlite>

  constructor() {
    this.db = getSqlite(loadConfig().sqlitePath)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS failed_login_counters (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        window_start TEXT NOT NULL,
        attempts INTEGER NOT NULL,
        locked_until TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_failed_login ON failed_login_counters(email, ip_hash);
    `)
  }

  private hashIp(ip: string) {
    return crypto.createHash('sha256').update(ip).digest('hex')
  }

  get(email: string, ip: string): FailedCounter | undefined {
    const ip_hash = this.hashIp(ip)
    const row = this.db
      .prepare('SELECT * FROM failed_login_counters WHERE email = ? AND ip_hash = ?')
      .get(email, ip_hash) as FailedCounter | undefined
    return row
  }

  increment(email: string, ip: string, windowSec = 30 * 60, threshold = 20, lockoutSec = 30 * 60): FailedCounter {
    const now = new Date()
    const ip_hash = this.hashIp(ip)
    const existing = this.get(email, ip)
    if (!existing) {
      const window_start = now.toISOString()
      this.db
        .prepare(
          'INSERT INTO failed_login_counters (email, ip_hash, window_start, attempts, locked_until) VALUES (?, ?, ?, ?, NULL)'
        )
        .run(email, ip_hash, window_start, 1)
      return { email, ip_hash, window_start, attempts: 1, locked_until: null }
    }
    const windowStart = new Date(existing.window_start)
    let attempts = existing.attempts
    let locked_until = existing.locked_until ? new Date(existing.locked_until) : null
    if (now.getTime() - windowStart.getTime() > windowSec * 1000) {
      // reset window
      attempts = 0
      locked_until = null
      this.db
        .prepare('UPDATE failed_login_counters SET window_start = ?, attempts = 0, locked_until = NULL WHERE email = ? AND ip_hash = ?')
        .run(now.toISOString(), email, ip_hash)
    }
    attempts += 1
    if (attempts >= threshold) {
      locked_until = new Date(now.getTime() + lockoutSec * 1000)
    }
    this.db
      .prepare('UPDATE failed_login_counters SET attempts = ?, locked_until = ? WHERE email = ? AND ip_hash = ?')
      .run(attempts, locked_until ? locked_until.toISOString() : null, email, ip_hash)
    return {
      email,
      ip_hash,
      window_start: existing.window_start,
      attempts,
      locked_until: locked_until ? locked_until.toISOString() : null,
    }
  }

  clear(email: string, ip: string) {
    const ip_hash = this.hashIp(ip)
    this.db.prepare('DELETE FROM failed_login_counters WHERE email = ? AND ip_hash = ?').run(email, ip_hash)
  }
}

export default FailedLoginCounterModel
