import 'dotenv/config'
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
  } catch (err: any) {
    console.error('Connection failed:')
    console.error('Name:', err?.name)
    console.error('Code:', err?.code)
    console.error('Errno:', err?.errno)
    console.error('SQLState:', err?.sqlState)
    console.error('Message:', err?.message)
    console.error('Stack:', err?.stack)
    process.exit(1)
  }
}

main()
