import { Expo, ExpoPushMessage, ExpoPushTicket } from 'expo-server-sdk'
import { loadConfig } from '../lib/config'
import { getSqlite } from '../lib/sqlite'

export interface StoreTokenInput {
  userId: number
  token: string
  platform?: string
  deviceId?: string
}

export class PushService {
  private expo: Expo
  private cfg = loadConfig().push
  private db = getSqlite(loadConfig().sqlitePath)

  constructor() {
    this.expo = new Expo()
  }

  private now() {
    return Date.now()
  }

  storeToken(input: StoreTokenInput) {
    if (!Expo.isExpoPushToken(input.token)) {
      throw new Error('invalid_expo_token')
    }
    const stmt = this.db.prepare(`
      INSERT INTO push_tokens (user_id, expo_token, platform, device_id, last_seen_at, created_at)
      VALUES (@userId, @token, @platform, @deviceId, @ts, @ts)
      ON CONFLICT(expo_token) DO UPDATE SET
        user_id=excluded.user_id,
        platform=excluded.platform,
        device_id=excluded.device_id,
        last_seen_at=excluded.last_seen_at
    `)
    const ts = this.now()
    stmt.run({ ...input, ts })
  }

  revokeToken(userId: number, token: string) {
    this.db.prepare(`UPDATE push_tokens SET revoked_at=@ts WHERE expo_token=@token AND user_id=@userId AND revoked_at IS NULL`).run({
      ts: this.now(),
      token,
      userId,
    })
  }

  listActiveTokens(userId: number): string[] {
    const rows = this.db
      .prepare('SELECT expo_token FROM push_tokens WHERE user_id = ? AND revoked_at IS NULL')
      .all(userId) as { expo_token: string }[]
    return rows.map((r) => r.expo_token)
  }

  async sendToUser(userId: number, message: Omit<ExpoPushMessage, 'to'>) {
    if (!this.cfg.enabled) return { dryRun: true, tickets: [] as ExpoPushTicket[] }
    const tokens = this.listActiveTokens(userId)
    return this.send(tokens, message)
  }

  async send(tokens: string[], message: Omit<ExpoPushMessage, 'to'>) {
    if (!tokens.length) return { tickets: [] as ExpoPushTicket[], count: 0 }
    const valid = tokens.filter((t) => Expo.isExpoPushToken(t))
    const chunks = this.expo.chunkPushNotifications(
      valid.map((t) => ({ ...message, to: t }))
    )
    const tickets: ExpoPushTicket[] = []
    for (const chunk of chunks) {
      if (this.cfg.dryRun) continue
      try {
        const res = await this.expo.sendPushNotificationsAsync(chunk)
        tickets.push(...res)
      } catch {
        console.warn('push_send_failed', { size: chunk.length })
      }
    }
    return { tickets, count: tickets.length }
  }
}

export default PushService
