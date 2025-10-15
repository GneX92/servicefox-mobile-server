import { getSqlite } from '../lib/sqlite.js'
import { loadConfig } from '../lib/config.js'

export type AuditEventType =
  | 'login_success'
  | 'login_failure'
  | 'logout_device'
  | 'logout_global'
  | 'token_refresh'
  | 'token_revoked'
  | 'lockout_engaged'
  | 'lockout_cleared'

export interface AuditEvent {
  id?: number
  ts: string
  event_type: AuditEventType
  user_identifier: string
  session_id?: string | null
  hashed_ip: string
  user_agent?: string | null
  reason?: string | null
  outcome: 'success' | 'failure'
}

export class AuditEventModel {
  private db = getSqlite(loadConfig().sqlitePath)

  append(ev: AuditEvent) {
    this.db
      .prepare(
        `INSERT INTO audit_events (ts, event_type, user_identifier, session_id, hashed_ip, user_agent, reason, outcome)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(ev.ts, ev.event_type, ev.user_identifier, ev.session_id ?? null, ev.hashed_ip, ev.user_agent ?? null, ev.reason ?? null, ev.outcome)
  }

  purgeOlderThan(tsIso: string) {
    this.db.prepare('DELETE FROM audit_events WHERE ts < ?').run(tsIso)
  }
}

export default AuditEventModel
