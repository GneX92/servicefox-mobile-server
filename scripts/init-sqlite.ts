import { loadConfig } from '../src/lib/config'
import { getSqlite, closeSqlite } from '../src/lib/sqlite'

async function main() {
  const cfg = loadConfig()
  const db = getSqlite(cfg.sqlitePath)
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      refresh_token_hash TEXT NOT NULL,
      refresh_token_salt TEXT NOT NULL,
      rotation_counter INTEGER NOT NULL DEFAULT 0,
      revoked_at TEXT,
      user_agent TEXT,
      device_fingerprint TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_revoked ON sessions(revoked_at);

    CREATE TABLE IF NOT EXISTS audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      event_type TEXT NOT NULL,
      user_identifier TEXT NOT NULL,
      session_id TEXT,
      hashed_ip TEXT NOT NULL,
      user_agent TEXT,
      reason TEXT,
      outcome TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_events_ts ON audit_events(ts);

    CREATE TABLE IF NOT EXISTS failed_login_counters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL,
      ip_hash TEXT NOT NULL,
      window_start TEXT NOT NULL,
      attempts INTEGER NOT NULL,
      locked_until TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS uq_failed_login ON failed_login_counters(email, ip_hash);

    CREATE TABLE IF NOT EXISTS push_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      expo_token TEXT NOT NULL UNIQUE,
      platform TEXT,
      device_id TEXT,
      last_seen_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      revoked_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_push_tokens_user ON push_tokens(user_id);
  `)
  closeSqlite()
  console.log(`SQLite initialized at ${cfg.sqlitePath}`)
}

main().catch((err) => { 
  console.error(err)
  process.exit(1)
})
