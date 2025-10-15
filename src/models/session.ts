import { randomUUID } from 'node:crypto'
import { getSqlite } from '../lib/sqlite.js'
import { loadConfig } from '../lib/config.js'
import crypto from 'node:crypto'

export interface Session {
  sid: string
  user_id: number
  created_at: string
  expires_at: string
  refresh_token_hash: string
  refresh_token_salt: string
  rotation_counter: number
  revoked_at: string | null
  user_agent?: string
  device_fingerprint?: string | null
}

function hashRefresh(token: string, salt: string) {
  return crypto.createHash('sha256').update(token + salt).digest('hex')
}

export class SessionModel {
  private db = getSqlite(loadConfig().sqlitePath)

  create(userId: number, refreshToken: string, ttlSec: number, userAgent?: string): Session {
    const sid = randomUUID()
    const now = new Date()
    const created_at = now.toISOString()
    const expires_at = new Date(now.getTime() + ttlSec * 1000).toISOString()
    const salt = crypto.randomBytes(16).toString('hex')
    const hash = hashRefresh(refreshToken, salt)
    this.db
      .prepare(
        `INSERT INTO sessions (sid, user_id, created_at, expires_at, refresh_token_hash, refresh_token_salt, rotation_counter, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(sid, userId, created_at, expires_at, hash, salt, userAgent || null)
    return {
      sid,
      user_id: userId,
      created_at,
      expires_at,
      refresh_token_hash: hash,
      refresh_token_salt: salt,
      rotation_counter: 0,
      revoked_at: null,
      user_agent: userAgent,
      device_fingerprint: null,
    }
  }

  getActiveByUser(userId: number): Session[] {
    return this.db
      .prepare('SELECT * FROM sessions WHERE user_id = ? AND revoked_at IS NULL')
      .all(userId) as Session[]
  }

  getBySid(sid: string): Session | undefined {
    const row = this.db.prepare('SELECT * FROM sessions WHERE sid = ?').get(sid)
    return row as Session | undefined
  }

  revokeSid(sid: string) {
    this.db.prepare('UPDATE sessions SET revoked_at = ? WHERE sid = ? AND revoked_at IS NULL').run(new Date().toISOString(), sid)
  }

  revokeAll(userId: number) {
    this.db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(new Date().toISOString(), userId)
  }

  rotate(sid: string, newRefresh: string): { newHash: string; newSalt: string; counter: number } | null {
    const s = this.getBySid(sid)
    if (!s || s.revoked_at) return null
    const newSalt = crypto.randomBytes(16).toString('hex')
    const newHash = hashRefresh(newRefresh, newSalt)
    const counter = s.rotation_counter + 1
    this.db
      .prepare('UPDATE sessions SET refresh_token_hash = ?, refresh_token_salt = ?, rotation_counter = ? WHERE sid = ?')
      .run(newHash, newSalt, counter, sid)
    return { newHash, newSalt, counter }
  }

  matches(s: Session, token: string): boolean {
    const hash = hashRefresh(token, s.refresh_token_salt)
    return hash === s.refresh_token_hash
  }
}

export default SessionModel
