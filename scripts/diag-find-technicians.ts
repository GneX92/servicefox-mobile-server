import 'dotenv/config.js'
import { createConnection, RowDataPacket } from 'mysql2/promise'
import { loadConfig } from '../src/lib/config'

async function main() {
  const cfg = loadConfig().legacyDb
  console.log('Connecting to MySQL...', cfg.host, cfg.port, cfg.database, 'ssl:', cfg.ssl)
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
    })
    const sql = `
      SELECT u.id, u.email, u.personalnr, COUNT(*) AS appt_count
      FROM users u
      JOIN serviceeinsatz_techniker st ON st.techniker = u.personalnr
      GROUP BY u.id, u.email, u.personalnr
      HAVING appt_count > 0
      ORDER BY appt_count DESC
      LIMIT 10
    `
    const [rows] = await conn.query<RowDataPacket[]>(sql)
    if (rows.length === 0) {
      console.log('No users with linked appointments found.')
    } else {
      console.log('Top users with linked appointments:')
      for (const r of rows as Array<{id: number, email: string, personalnr: string, appt_count: number}>) {
        console.log(
          JSON.stringify({
            id: r.id,
            email: r.email,
            personalnr: r.personalnr,
            appt_count: r.appt_count,
          })
        )
      }
    }
    await conn.end()
  } catch (e) {
    const err = e as { name?: string; code?: string | number; message?: string; sqlState?: string }
    console.error('Error:', err.name, err.code, err.sqlState, err.message)
    process.exit(2)
  }
}

main()
