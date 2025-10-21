import 'dotenv/config.js'
import { createConnection, RowDataPacket } from 'mysql2/promise'
import { loadConfig } from '../src/lib/config'

async function main() {
  const cfg = loadConfig().legacyDb
  const userId = Number(process.env.DIAG_USER_ID || '0')
  if (!Number.isFinite(userId) || userId <= 0) {
    console.error('Set DIAG_USER_ID to a valid numeric legacy users.id')
    process.exit(1)
  }
  // Match AppointmentsService: from start of today to 7 days ahead (exclusive upper bound)
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const endExclusive = new Date(startOfToday.getTime() + 8 * 24 * 60 * 60 * 1000)
  const sql = `
    SELECT 
      se.id, se.einsatz, se.anlagenbauer, se.auftraggeber, se.kommission, se.strasse, se.plz, se.ort, se.land,
      se.termin_von, se.termin_bis, se.ursprungstermin, se.ansprechpartner, se.telefon, se.email,
      se.uebernachtung, se.prio, se.plt, se.entwicklung, se.info, se.vertrag, se.vergabe, se.rechnung_bearbeitung,
      se.ins_user, se.ins_date, se.upd_user, se.upd_date
    FROM serviceeinsatz se
    INNER JOIN serviceeinsatz_techniker st ON st.serviceeinsatz = se.id
  WHERE st.techniker = ? AND se.termin_von >= ? AND se.termin_von < ?
    ORDER BY se.termin_von DESC
  `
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
    // Resolve users.personalnr (varchar) from the provided users.id
    const [urows] = await conn.query<RowDataPacket[]>(
      'SELECT personalnr FROM users WHERE id = ? LIMIT 1',
      [userId]
    )
    const personalnr = (urows[0] as RowDataPacket)?.personalnr as string | null | undefined
    if (!personalnr || String(personalnr).trim().length === 0) {
      console.error(`User id ${userId} has no personalnr; nothing to query`)
      await conn.end()
      process.exit(0)
    }
  const [rows] = await conn.query<RowDataPacket[]>(sql, [String(personalnr), startOfToday, endExclusive])
    console.log('Row count:', rows.length)
    if (rows.length > 0) {
      const first = rows[0]
      console.log('First row sample:', JSON.stringify(first))
    }
    await conn.end()
  } catch (e) {
    const err = e as { name?: string; code?: string | number; message?: string; sqlState?: string }
    console.error('Error:', err.name, err.code, err.sqlState, err.message)
    process.exit(2)
  }
}

main()
