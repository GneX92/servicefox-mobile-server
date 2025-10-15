import { Expo, ExpoPushMessage, ExpoPushTicket } from 'expo-server-sdk'
import { loadConfig } from '../lib/config.js'
import { getSqlite } from '../lib/sqlite.js'

// Eingabedaten für Speichern/Upsert eines Push Tokens
export interface StoreTokenInput {
  userId: number
  token: string
  platform?: string
  deviceId?: string
}

// Fehler wenn das Token kein gültiges Expo Push Token ist
class InvalidExpoPushTokenError extends Error {
  constructor(public raw: string) {
    super('invalid_expo_token')
  }
}

// Fehler beim Speichern in SQLite
class PushTokenPersistenceError extends Error {
  constructor(message: string) {
    super(message || 'push_token_persist_failed')
  }
}

export class PushService {
  private expo: Expo
  private pushConfig = loadConfig().push // Konfiguration laden
  private db = getSqlite(loadConfig().sqlitePath)

  constructor() {
    // Access Token optional (für Auth gegen Expo Push Service)
    this.expo = new Expo({ accessToken: process.env.EXPO_ACCESS_TOKEN })
    this.ensureSchema()
  }

  // Erstellt Tabelle (idempotent)
  private ensureSchema(): void {
    this.db.prepare(`
      CREATE TABLE IF NOT EXISTS push_tokens (
        expo_token TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL,
        platform TEXT,
        device_id TEXT,
        last_seen_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        revoked_at INTEGER
      )
    `).run()
    // Index für schnelles Filtern nach Nutzer
    try {
      this.db.prepare('CREATE INDEX IF NOT EXISTS idx_push_tokens_user ON push_tokens(user_id)').run()
    } catch { /* ignorieren */ }
  }

  // Aktueller Unix Timestamp (ms)
  private now(): number {
    return Date.now()
  }

  // Speichert oder aktualisiert ein Expo Push Token (Upsert)
  storeToken(input: StoreTokenInput): void {
    const trimmedToken = (input.token || '').trim()
    // Validierung gegen getrimmtes Token
    if (!Expo.isExpoPushToken(trimmedToken)) {
      throw new InvalidExpoPushTokenError(trimmedToken)
    }
    const upsertStmt = this.db.prepare(`
      INSERT INTO push_tokens (user_id, expo_token, platform, device_id, last_seen_at, created_at)
      VALUES (@userId, @token, @platform, @deviceId, @ts, @ts)
      ON CONFLICT(expo_token) DO UPDATE SET
        user_id=excluded.user_id,
        platform=excluded.platform,
        device_id=excluded.device_id,
        last_seen_at=excluded.last_seen_at
    `)
    const timestamp = this.now()
    try {
      upsertStmt.run({
        userId: input.userId,
        token: trimmedToken,
        platform: input.platform,
        deviceId: input.deviceId,
        ts: timestamp,
      })
    } catch (err) {
      console.error('push_token_upsert_failed', { token: trimmedToken, userId: input.userId, error: (err as Error)?.message })
      throw new PushTokenPersistenceError((err as Error)?.message)
    }
  }

  // Markiert ein einzelnes Token als widerrufen
  revokeToken(userId: number, token: string): void {
    this.db.prepare('UPDATE push_tokens SET revoked_at=@ts WHERE expo_token=@token AND user_id=@userId AND revoked_at IS NULL').run({
      ts: this.now(),
      token,
      userId,
    })
  }

  /**
   * Widerruft alle aktiven Tokens eines Nutzers.
   * gibt Anzahl betroffener Datensätze zurück
   */
  revokeAllTokens(userId: number): number {
    const res = this.db
      .prepare('UPDATE push_tokens SET revoked_at=@ts WHERE user_id=@userId AND revoked_at IS NULL')
      .run({ ts: this.now(), userId })
    return res.changes ?? 0
  }

  // Liefert alle aktiven (nicht widerrufenen) Expo Tokens eines Nutzers
  listActiveTokens(userId: number): string[] {
    const rows = this.db
      .prepare('SELECT expo_token FROM push_tokens WHERE user_id = ? AND revoked_at IS NULL')
      .all(userId) as { expo_token: string }[]
    return rows.map(r => r.expo_token)
  }


   // Prüft ob ein Token aktuell registriert (nicht widerrufen) ist.
  isTokenRegistered(token: string): boolean {
    if (!token) return false
    const row = this.db
      .prepare('SELECT 1 AS ok FROM push_tokens WHERE expo_token = ? AND revoked_at IS NULL LIMIT 1')
      .get(token) as { ok?: number } | undefined
    return !!row?.ok
  }

  /**
   * Sendet eine Nachricht an alle aktiven Tokens eines Nutzers.
   * Gibt bei deaktiviertem Push oder fehlenden Tokens ein Dry-Run Ergebnis zurück.
   */
  async sendToUser(userId: number, message: Omit<ExpoPushMessage, 'to'>): Promise<
    { dryRun: true; tickets: ExpoPushTicket[] } | { tickets: ExpoPushTicket[]; count: number }
  > {
    const title = (message as { title?: string }).title
    if (!this.pushConfig.enabled) {
      console.info('push_send_skipped', { reason: 'disabled', userId, title })
      return { dryRun: true, tickets: [] }
    }
    const tokens = this.listActiveTokens(userId)
    if (!tokens.length) {
      console.info('push_send_skipped', { reason: 'no_tokens', userId, title })
      return { dryRun: true, tickets: [] }
    }
    console.info('push_send_user_attempt', { userId, tokenCount: tokens.length, title })
    const result = await this.send(tokens, message)
    console.info('push_send_user_result', { userId, requested: tokens.length, sentTickets: result.count })
    return result
  }

  /**
   * Sendet eine Nachricht an eine Menge von Tokens (Chunking durch Expo SDK).
   * Liefert Tickets + Anzahl erfolgreicher Tickets.
   */
  async send(tokens: string[], message: Omit<ExpoPushMessage, 'to'>): Promise<{ tickets: ExpoPushTicket[]; count: number }> {
    if (!tokens.length) return { tickets: [], count: 0 }
    const validTokens = tokens.filter(t => Expo.isExpoPushToken(t))
    if (!validTokens.length) {
      console.warn('push_send_skipped', { reason: 'no_valid_tokens', attempted: tokens.length })
      return { tickets: [], count: 0 }
    }
    const notificationChunks = this.expo.chunkPushNotifications(
      validTokens.map(t => ({ ...message, to: t }))
    )
    const tickets: ExpoPushTicket[] = []
    for (const chunk of notificationChunks) {
      if (this.pushConfig.dryRun) continue // Dry-Run: keine echten Requests
      try {
        const msgTitle = (message as { title?: string }).title
        console.info('push_send_chunk_attempt', { size: chunk.length, title: msgTitle })
        const chunkTickets = await this.expo.sendPushNotificationsAsync(chunk)
        tickets.push(...chunkTickets)
        const failures = chunkTickets.filter(t => t.status !== 'ok')
        if (failures.length) {
          console.warn('push_send_chunk_partial_failure', { failures: failures.length, size: chunk.length })
        } else {
          console.info('push_send_chunk_success', { size: chunk.length })
        }
      } catch (err) {
        console.warn('push_send_failed', { size: chunk.length, error: (err as Error)?.message })
      }
    }
    return { tickets, count: tickets.length }
  }
}

export default PushService
