import 'dotenv/config.js'
import { loadConfig } from '../src/lib/config'
import { createConnection } from 'mysql2/promise'

async function main() {
  const cfg = loadConfig().legacyDb
  const start = Date.now()
  console.log('Checking MySQL connectivity...')
  console.log('Host:', cfg.host)
  console.log('Port:', cfg.port)
  console.log('Database:', cfg.database)
  console.log('User:', cfg.user)
  console.log('SSL:', cfg.ssl)
  if (cfg.ssl) {
    console.log('SSL rejectUnauthorized:', cfg.sslRejectUnauthorized)
    if (cfg.sslCaPath) console.log('SSL CA path:', cfg.sslCaPath)
  }
  try {
    const conn = await createConnection({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      ssl: cfg.ssl
        ? {
            rejectUnauthorized: cfg.sslRejectUnauthorized,
            ca: cfg.sslCaPath ? await (await import('node:fs/promises')).readFile(cfg.sslCaPath, 'utf8') : undefined,
          }
        : undefined,
      connectTimeout: 8000,
    })
    const [rows] = await conn.query('SELECT 1 AS ok')
    console.log('Query result:', rows)
    await conn.end()
    console.log(`Success in ${Date.now() - start}ms`)
    process.exit(0)
  } catch (err: unknown) {
    console.error('Connection failed:')
    if (err instanceof Error) {
      // Some DB libraries attach extra fields to the Error object; include them when present.
      const dbErr = err as Error & { code?: string; errno?: number; sqlState?: string }
      console.error('Name:', dbErr.name)
      console.error('Code:', dbErr.code)
      console.error('Errno:', dbErr.errno)
      console.error('SQLState:', dbErr.sqlState)
      console.error('Message:', dbErr.message)
      console.error('Stack:', dbErr.stack)
    } else if (typeof err === 'object' && err !== null) {
      const e = err as Record<string, unknown>
      console.error('Name:', e['name'])
      console.error('Code:', e['code'])
      console.error('Errno:', e['errno'])
      console.error('SQLState:', e['sqlState'])
      console.error('Message:', e['message'])
      console.error('Stack:', e['stack'])
    } else {
      console.error('Error value:', err)
    }
    process.exit(1)
  }
}

main()
