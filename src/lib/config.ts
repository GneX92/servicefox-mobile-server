export interface JwtConfig {
  iss: string
  aud: string
  accessTtlSec: number
  refreshTtlSec: number
  privateKey: string
}

export interface LegacyDbConfig {
  host: string
  user: string
  password: string
  database: string
  port: number
  ssl: boolean
  sslRejectUnauthorized: boolean
  sslCaPath?: string
}

export interface AuthConfig {
  port: number
  host: string
  sqlitePath: string
  rateLimitRpm: number
  allowedRoles: string[]
  roleMap: Record<string, string>
  jwt: JwtConfig
  legacyDb: LegacyDbConfig
  push: PushConfig
  poller: PollerConfig
}

export interface PushConfig {
  enabled: boolean
  dryRun: boolean
  maxBatch: number
}

export interface PollerConfig {
  serviceeinsatzIntervalMs: number
  serviceeinsatzBatchSize: number
  enabled: boolean
  startDelayMs: number
}

function parseNumber(name: string, def: number): number {
  const v = process.env[name]
  if (!v) return def
  const n = Number(v)
  if (Number.isFinite(n)) return n
  throw new Error(`Invalid number for ${name}`)
}

function parseJson<T>(name: string, def: T): T {
  const v = process.env[name]
  if (!v) return def
  try {
    return JSON.parse(v) as T
  } catch (e) {
    throw new Error(`Invalid JSON for ${name}\n\n${e}`)
  }
}

export function loadConfig(): AuthConfig {
  const port = parseNumber('PORT', 3000)
  const host = process.env.HOST || '0.0.0.0'
  const sqlitePath = process.env.SQLITE_PATH || './data/auth.db'
  const rateLimitRpm = parseNumber('RATE_LIMIT_RPM', 100)

  const allowedRoles = (process.env.ALLOWED_ROLES || 'technicians,IT')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  const roleMap = parseJson<Record<string, string>>('ROLE_MAP', { '9': 'technicians', '24': 'IT' })

  const jwt: JwtConfig = {
    iss: process.env.JWT_ISS || 'servicefox',
    aud: process.env.JWT_AUD || 'servicefox-mobile',
    accessTtlSec: parseNumber('JWT_ACCESS_TTL', 1800),
    refreshTtlSec: parseNumber('JWT_REFRESH_TTL', 14 * 24 * 60 * 60),
    privateKey: process.env.JWT_PRIVATE_KEY || 'dev-secret',
  }

  const legacyDb: LegacyDbConfig = {
    host: process.env.LEGACY_DB_HOST || 'localhost',
    user: process.env.LEGACY_DB_USER || 'root',
    password: process.env.LEGACY_DB_PASS || '',
    database: process.env.LEGACY_DB_NAME || 'legacy',
    port: parseNumber('LEGACY_DB_PORT', 3306),
    ssl: parseBool('LEGACY_DB_SSL', false),
    sslRejectUnauthorized: parseBool('LEGACY_DB_SSL_REJECT_UNAUTHORIZED', true),
    sslCaPath: process.env.LEGACY_DB_SSL_CA_PATH,
  }

  const push: PushConfig = {
    enabled: parseBool('PUSH_ENABLED', true),
    dryRun: parseBool('PUSH_DRY_RUN', false),
    maxBatch: parseNumber('PUSH_MAX_BATCH', 100),
  }

  const poller: PollerConfig = {
    enabled: parseBool('SERVICEEINSATZ_POLLER_ENABLED', true),
    serviceeinsatzIntervalMs: parseNumber('SERVICEEINSATZ_POLLER_INTERVAL_MS', 30_000),
    serviceeinsatzBatchSize: parseNumber('SERVICEEINSATZ_POLLER_BATCH_SIZE', 200),
    startDelayMs: parseNumber('SERVICEEINSATZ_POLLER_START_DELAY_MS', 5_000),
  }

  return {
    port,
    host,
    sqlitePath,
    rateLimitRpm,
    allowedRoles,
    roleMap,
    jwt,
    legacyDb,
    push,
    poller,
  }
}

export default loadConfig

function parseBool(name: string, def: boolean): boolean {
  const v = process.env[name]
  if (v === undefined) return def
  return /^(1|true|yes|on)$/i.test(String(v))
}
