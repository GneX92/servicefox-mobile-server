import { getMysqlPool } from '../lib/mysql.js'
import type { RowDataPacket } from 'mysql2/promise'
import { getSqlite } from '../lib/sqlite.js'
import { loadConfig } from '../lib/config.js'
import PushService from './push.service.js'

// Interne Aggregation eines serviceeinsatz Datensatzes (mehrere Techniker zusammengefasst)
interface PollAggregate {
  einsatz: string | null
  kommission: string | null
  termin_von: string | null
  termin_bis: string | null
  insTs?: string | null
  updTs?: string | null
  technicians: Set<string>
}

// Snapshot wie er in SQLite persistiert wird (vereinfachte Form)
interface PersistedStateRow {
  id: number
  einsatz: string | null
  kommission: string | null
  termin_von: string | null
  termin_bis: string | null
  technicians: string[]
}

/**
 * Pollt die Legacy-MySQL-Tabelle `serviceeinsatz` nach eingefügten/aktualisierten Zeilen.
 * Pflegt einen im Speicher gehaltenen Cache des zuletzt gesehenen INS/UPD-Zeitstempels und persistiert diesen Marker in SQLite,
 * sodass Neustarts ab dem zuletzt verarbeiteten Punkt fortgesetzt werden.
 */
export class ServiceEinsatzPollerService {
  private pollTimerHandle: NodeJS.Timeout | null = null
  private readonly stateDb = getSqlite(loadConfig().sqlitePath)
  private lastProcessedTimestamp: string | null = null // ISO string (UTC)
  private isRunning = false
  private intervalMs: number
  private maxRowsPerPoll: number
  private initialDelayMs: number
  private isEnabled: boolean
  private push: PushService
  private static readonly STATE_TABLE = 'serviceeinsatz_poll'
  private static readonly STATE_DETAIL_TABLE = 'serviceeinsatz_state'
  // Anzahl Tage im Voraus für Fenster zur Lösch-Erkennung (inkl. heute)
  private static readonly WINDOW_LOOKAHEAD_DAYS = 7

  constructor(opts?: { intervalMs?: number; batchSize?: number; startDelayMs?: number; enabled?: boolean; pushService?: PushService }) {
    const cfg = loadConfig().poller
    this.intervalMs = opts?.intervalMs ?? cfg.serviceeinsatzIntervalMs
    this.maxRowsPerPoll = opts?.batchSize ?? cfg.serviceeinsatzBatchSize
    this.initialDelayMs = opts?.startDelayMs ?? cfg.startDelayMs
    this.isEnabled = opts?.enabled ?? cfg.enabled
    this.push = opts?.pushService ?? new PushService()
    this.ensureStateTable()
    this.loadCursor()
  }

  /** Initialisiert notwendige Tabellen (idempotent) */
  private ensureStateTable() {
    this.stateDb.prepare(
      `CREATE TABLE IF NOT EXISTS ${ServiceEinsatzPollerService.STATE_TABLE} (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        last_ts TEXT
      )`
    ).run()
    const row = this.stateDb.prepare(`SELECT id FROM ${ServiceEinsatzPollerService.STATE_TABLE} WHERE id = 1`).get() as { id: number } | undefined

    if (!row) {
      this.stateDb.prepare(`INSERT INTO ${ServiceEinsatzPollerService.STATE_TABLE} (id, last_ts) VALUES (1, NULL)`).run()
    }

    // Detail-Tabelle für Diff/Change-Detection
    this.stateDb.prepare(
      `CREATE TABLE IF NOT EXISTS ${ServiceEinsatzPollerService.STATE_DETAIL_TABLE} (
        id INTEGER PRIMARY KEY,
        einsatz TEXT,
        kommission TEXT,
        termin_von TEXT,
        termin_bis TEXT,
        technicians TEXT NOT NULL -- JSON array of personalnr strings
      )`
    ).run()

    // Migration: fehlende Spalten ergänzen (nur wenn nicht vorhanden)
    try {
      const hasCol = this.stateDb.prepare(`PRAGMA table_info(${ServiceEinsatzPollerService.STATE_DETAIL_TABLE})`).all() as { name: string }[]
      if (!hasCol.some((c) => c.name === 'termin_von')) {
        this.stateDb.prepare(`ALTER TABLE ${ServiceEinsatzPollerService.STATE_DETAIL_TABLE} ADD COLUMN termin_von TEXT`).run()
      }
      if (!hasCol.some((c) => c.name === 'termin_bis')) {
        this.stateDb.prepare(`ALTER TABLE ${ServiceEinsatzPollerService.STATE_DETAIL_TABLE} ADD COLUMN termin_bis TEXT`).run()
      }
      if (!hasCol.some((c) => c.name === 'kommission')) {
        this.stateDb.prepare(`ALTER TABLE ${ServiceEinsatzPollerService.STATE_DETAIL_TABLE} ADD COLUMN kommission TEXT`).run()
      }
    } catch { /* ignore */ }
  }

  // Lädt zuletzt verarbeitete Zeitmarke aus SQLite
  private loadCursor() {
    const row = this.stateDb.prepare(`SELECT last_ts FROM ${ServiceEinsatzPollerService.STATE_TABLE} WHERE id = 1`).get() as { last_ts?: string | null } | undefined
    this.lastProcessedTimestamp = row?.last_ts ?? null
  }

  //Persistiert neue Zeitmarke
  private persistCursor(ts: string) {
    this.stateDb.prepare(`UPDATE ${ServiceEinsatzPollerService.STATE_TABLE} SET last_ts = ? WHERE id = 1`).run(ts)
    this.lastProcessedTimestamp = ts
  }

  // Returns the currently cached last timestamp (ISO) used for filtering.
  getLastTimestamp() {
    return this.lastProcessedTimestamp
  }

  // More explicit alias if used elsewhere in future
  getLastProcessedTimestamp() {
    return this.lastProcessedTimestamp
  }

  // Startet Polling (falls aktiviert)
  start() {
    if (this.isRunning) return
    if (!this.isEnabled) return
    this.isRunning = true
    this.pollTimerHandle = setTimeout(() => {
      if (!this.isRunning) return
      this.poll().catch((e) => console.warn('serviceeinsatz_poll_error_initial', e))
      this.pollTimerHandle = setInterval(
        () => this.poll().catch((e) => console.warn('serviceeinsatz_poll_error', e)),
        this.intervalMs
      ) as unknown as NodeJS.Timeout
    }, this.initialDelayMs) as unknown as NodeJS.Timeout
  }

  // Stoppt Polling
  stop() {
    this.isRunning = false
    if (this.pollTimerHandle) clearInterval(this.pollTimerHandle)
    this.pollTimerHandle = null
  }

  // Kernlogik: liest Änderungen aus Legacy-MySQL und erzeugt Push-Nachrichten
  private async poll() {
    if (process.env.TEST_USE_FAKE_LEGACY === '1') return // skip in fake mode
    const pool = await getMysqlPool()
    interface RawRow {
      id: number | string
      einsatz?: string | null
      kommission?: string | null
      termin_von?: string | Date | number | null
      termin_bis?: string | Date | number | null
      ins_date?: string | Date | number | null
      upd_date?: string | Date | number | null
      techniker?: string | null
    }
    const params: string[] = []
    let where = ''
    if (this.lastProcessedTimestamp) {
      where = 'WHERE (se.upd_date IS NOT NULL AND se.upd_date > ?) OR (se.ins_date IS NOT NULL AND se.ins_date > ?)'
      params.push(this.lastProcessedTimestamp, this.lastProcessedTimestamp)
    }
    // kommission & termin_bis selektieren, da später ausgewertet
    const sql = `SELECT se.id, se.einsatz, se.kommission, se.termin_von, se.termin_bis, se.ins_date, se.upd_date, st.techniker
                 FROM serviceeinsatz se
                 INNER JOIN serviceeinsatz_techniker st ON st.serviceeinsatz = se.id
                 ${where}
                 ORDER BY COALESCE(se.upd_date, se.ins_date) ASC
                 LIMIT ${this.maxRowsPerPoll}`
    const [raw] = await pool.query<RowDataPacket[]>(sql, params)
    const changedRows = raw as unknown as RawRow[]
    if (!changedRows.length) return
    // Gruppieren nach serviceeinsatz.id (Techniker zusammenfassen)
    const aggregates = new Map<number, PollAggregate>()
    let maxObservedTimestamp: string | null = null
    for (const r of changedRows) {
      const id = Number(r.id)
      if (!aggregates.has(id)) {
        aggregates.set(id, {
          einsatz: r.einsatz ?? null,
          kommission: r.kommission ?? null,
          termin_von: r.termin_von ? this.toIso(r.termin_von) : null,
          termin_bis: r.termin_bis ? this.toIso(r.termin_bis) : null,
          technicians: new Set<string>()
        })
      }
      const agg = aggregates.get(id)!
      const insTs = r.ins_date ? this.toIso(r.ins_date) : null
      const updTs = r.upd_date ? this.toIso(r.upd_date) : null
      agg.insTs = insTs ?? agg.insTs
      agg.updTs = updTs ?? agg.updTs
      if (r.termin_bis && !agg.termin_bis) agg.termin_bis = this.toIso(r.termin_bis)
      if (r.techniker) agg.technicians.add(String(r.techniker))
      const rowTimestamp = updTs ?? insTs
      if (rowTimestamp && (!maxObservedTimestamp || rowTimestamp > maxObservedTimestamp)) maxObservedTimestamp = rowTimestamp
    }

    // Alle betroffenen personalnr ermitteln
    const allPersonalNr = Array.from(new Set(Array.from(aggregates.values()).flatMap((g) => Array.from(g.technicians))))
    const personalNrToUserId = await this.lookupUserIdsByPersonalNr(pool, allPersonalNr)

    for (const [id, data] of aggregates.entries()) {
      const action = this.classifyAction(data.insTs, data.updTs)
      // Vorherige Version für Diff-Erkennung laden (vor Upsert!)
      const previous = this.getStateDetail(id)
      const techniciansArr = Array.from(data.technicians)
      const changed = !previous || this.hasMeaningfulChange(previous, {
        einsatz: data.einsatz ?? null,
        kommission: data.kommission ?? null,
        termin_von: data.termin_von ?? null,
        termin_bis: data.termin_bis ?? null,
        technicians: techniciansArr,
      })
      // Persistieren (Upsert) neuer Snapshot
      this.upsertStateDetail(id, data.einsatz, data.kommission, data.termin_von ?? null, data.termin_bis ?? null, techniciansArr)
      // Bei unveränderten Feldern kein weiteres Push (Rauschen vermeiden)
      if (previous && action === 'updated' && !changed) continue
      // Push-Benachrichtigungen je Techniker
      for (const pn of data.technicians) {
        const userId = personalNrToUserId.get(pn)
        if (!userId) continue
        const title = this.getTitle(action)
        const body = this.formatBody({ id, einsatz: data.einsatz, kommission: data.kommission, termin_von: data.termin_von ?? null, termin_bis: data.termin_bis ?? null })
        this.push.sendToUser(userId, { title, body, data: { appointmentId: id, action, type: 'serviceeinsatz' } }).catch(() => {})
      }
    }

    if (maxObservedTimestamp) this.persistCursor(maxObservedTimestamp)
    await this.detectWindowDeletions(pool)
  }

  // Konvertiert verschiedene Datumstypen in ISO-String (UTC)
  private toIso(v: unknown): string {
    const d = typeof v === 'string' || v instanceof Date ? new Date(v as string | Date) : new Date(Number(v))
    if (isNaN(d.getTime())) {
      throw new Error(`Invalid date value: ${v}`)
    }
    return d.toISOString()
  }

  // Klassifiziert Aktion anhand INS/UPD Timestamps
  private classifyAction(ins?: string | null, upd?: string | null): 'created' | 'updated' {
    if (!upd) return 'created'
    if (!ins) return 'updated'
    // Falls Update-Zeitstempel sich vom Insert unterscheidet, als Update behandeln
    return upd !== ins ? 'updated' : 'created'
  }

  // Upsert Detail-Snapshot in SQLite
  private upsertStateDetail(id: number, einsatz: string | null, kommission: string | null, terminVon: string | null, terminBis: string | null, technicians: string[]) {
    this.stateDb.prepare(
      `INSERT INTO ${ServiceEinsatzPollerService.STATE_DETAIL_TABLE} (id, einsatz, kommission, termin_von, termin_bis, technicians)
       VALUES (@id, @einsatz, @kommission, @termin_von, @termin_bis, @techs)
       ON CONFLICT(id) DO UPDATE SET einsatz=excluded.einsatz, kommission=excluded.kommission, termin_von=excluded.termin_von, termin_bis=excluded.termin_bis, technicians=excluded.technicians`
    ).run({ id, einsatz, kommission, termin_von: terminVon, termin_bis: terminBis, techs: JSON.stringify(technicians) })
  }

  // Holt vorherigen Snapshot für Diff / Lösch-Erkennung
  private getStateDetail(id: number): PersistedStateRow | null {
    const row = this.stateDb.prepare(
      `SELECT id, einsatz, kommission, termin_von, termin_bis, technicians FROM ${ServiceEinsatzPollerService.STATE_DETAIL_TABLE} WHERE id = ?`
    ).get(id) as { id: number; einsatz?: string | null; kommission?: string | null; termin_von?: string | null; termin_bis?: string | null; technicians?: string } | undefined
    if (!row) return null
    let techs: string[] = []
    try {
      techs = row.technicians ? (JSON.parse(row.technicians) as string[]) : []
    } catch { /* ignore JSON parse error */ }
    return {
      id: row.id,
      einsatz: row.einsatz ?? null,
      kommission: row.kommission ?? null,
      termin_von: row.termin_von ?? null,
      termin_bis: row.termin_bis ?? null,
      technicians: techs,
    }
  }

  // Prüft ob für Nutzer relevante Felder geändert wurden
  private hasMeaningfulChange(
    prev: Pick<PersistedStateRow, 'einsatz' | 'kommission' | 'termin_von' | 'termin_bis' | 'technicians'>,
    next: Pick<PersistedStateRow, 'einsatz' | 'kommission' | 'termin_von' | 'termin_bis' | 'technicians'>
  ): boolean {
    if (prev.einsatz !== next.einsatz) return true
    if (prev.kommission !== next.kommission) return true
    if (prev.termin_von !== next.termin_von) return true
    if (prev.termin_bis !== next.termin_bis) return true
    // Techniker-Liste (als Set) vergleichen
    const a = new Set(prev.technicians)
    const b = new Set(next.technicians)
    if (a.size !== b.size) return true
    for (const t of a) if (!b.has(t)) return true
    return false
  }

  // Liefert Mapping personalnr -> userId für Push-Zustellung
  private async lookupUserIdsByPersonalNr(pool: Awaited<ReturnType<typeof getMysqlPool>>, personalnrs: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>()
    if (!personalnrs.length) return map
    const placeholders = personalnrs.map(() => '?').join(',')
    const sql = `SELECT id, personalnr FROM users WHERE personalnr IN (${placeholders})`
    const [rows] = await pool.query<RowDataPacket[]>(sql, personalnrs)
    interface UserPersonalRow { id: number | string; personalnr?: string | null }
    for (const r of rows as unknown as UserPersonalRow[]) {
      if (r.personalnr) map.set(String(r.personalnr), Number(r.id))
    }
    return map
  }

  // Erkennt gelöschte Termine im Sichtfenster und sendet 'deleted' Push + räumt State
  private async detectWindowDeletions(pool: Awaited<ReturnType<typeof getMysqlPool>>) {
    // Fenster: heute bis inkl. +WINDOW_LOOKAHEAD_DAYS (Exklusivgrenze +1 Tag)
    const now = new Date()
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const endExclusive = new Date(startOfToday.getTime() + (ServiceEinsatzPollerService.WINDOW_LOOKAHEAD_DAYS + 1) * 24 * 60 * 60 * 1000)
    // Alle IDs aus Legacy-System im Fenster
    const [legacyRows] = await pool.query<RowDataPacket[]>(
      `SELECT DISTINCT se.id
       FROM serviceeinsatz se
       INNER JOIN serviceeinsatz_techniker st ON st.serviceeinsatz = se.id
       WHERE se.termin_von >= ? AND se.termin_von < ?`,
      [startOfToday, endExclusive]
    )
    interface LegacyIdRow { id: number | string }
    const liveIds = new Set<number>((legacyRows as unknown as LegacyIdRow[]).map((r) => Number(r.id)))
    // Alle im State gespeicherten IDs im Fenster
    const stateRows = this.stateDb.prepare(
      `SELECT id, einsatz, kommission, termin_von, termin_bis, technicians FROM ${ServiceEinsatzPollerService.STATE_DETAIL_TABLE}
       WHERE termin_von >= @from AND termin_von < @to`
    ).all({ from: startOfToday.toISOString(), to: endExclusive.toISOString() }) as { id: number; einsatz?: string | null; kommission?: string | null; termin_von?: string | null; termin_bis?: string | null; technicians: string }[]
    if (!stateRows.length) return
    const removed = stateRows.filter((r) => !liveIds.has(r.id))
    if (!removed.length) return
    // Alle betroffenen personalnr ermitteln
    const allPersonalNr: string[] = []
    for (const r of removed) {
      try {
        const techs = JSON.parse(r.technicians) as string[]
        allPersonalNr.push(...techs)
      } catch { /* ignore parse error */ }
    }
    const pnToUser = await this.lookupUserIdsByPersonalNr(pool, Array.from(new Set(allPersonalNr)))
    for (const r of removed) {
      let techs: string[] = []
      try { techs = JSON.parse(r.technicians) as string[] } catch { /* ignore parse error */ }
      for (const pn of techs) {
        const userId = pnToUser.get(pn)
        if (!userId) continue
        const body = this.formatBody({
          id: r.id,
          einsatz: r.einsatz ?? null,
          kommission: r.kommission ?? null,
          termin_von: r.termin_von ?? null,
          termin_bis: r.termin_bis ?? null,
          deleted: true,
        })
        this.push.sendToUser(userId, { title: this.getTitle('deleted'), body, data: { appointmentId: r.id, action: 'deleted', type: 'serviceeinsatz' } }).catch(() => {})
      }
      this.stateDb.prepare(`DELETE FROM ${ServiceEinsatzPollerService.STATE_DETAIL_TABLE} WHERE id = ?`).run(r.id)
    }
  }

  // Lokalisierter Titel für Push-Benachrichtigung
  private getTitle(action: 'created' | 'updated' | 'deleted'): string {
    switch (action) {
      case 'created': return 'Neuer Termin'
      case 'updated': return 'Terminänderung'
      case 'deleted': return 'Termin entfernt'
    }
  }

  // Baut kompakten Body-Text für Push
  private formatBody(opts: { id: number; einsatz: string | null; kommission: string | null; termin_von: string | null; termin_bis: string | null; deleted?: boolean }): string {
    const { id, einsatz, kommission, termin_von, termin_bis, deleted } = opts
    const parts: string[] = []
    if (einsatz) parts.push(einsatz)
    if (kommission) parts.push(kommission)
    const timePart = this.formatRange(termin_von, termin_bis)
    if (timePart) parts.push(timePart)
    if (!parts.length) parts.push(`Serviceeinsatz #${id}`)
    if (deleted) parts.push('entfernt')
    return parts.join(' | ')
  }

  // Formatiert Zeitspanne (de-DE) oder liefert null
  private formatRange(startIso: string | null, endIso: string | null): string | null {
    if (!startIso) return null
    try {
      const start = new Date(startIso)
      if (isNaN(start.getTime())) return null
      const end = endIso ? new Date(endIso) : null
      const sameDay = !!end && start.toDateString() === end.toDateString()
      const dFmt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit' })
      const tFmt = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', hour12: false })
      const startDate = dFmt.format(start)
      const startTime = tFmt.format(start)
      if (!end || isNaN(end.getTime())) return `${startDate} ${startTime}`
      const endTime = tFmt.format(end)
      if (sameDay) return `${startDate} ${startTime} - ${endTime}`
      const endDate = dFmt.format(end)
      return `${startDate} ${startTime} – ${endDate} ${endTime}`
    } catch {
      return null
    }
  }
}

export default ServiceEinsatzPollerService
