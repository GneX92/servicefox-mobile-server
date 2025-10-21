import { getMysqlPool } from '../lib/mysql.js'
import type { RowDataPacket } from 'mysql2/promise'

export interface Appointment {
  id: number
  title: string
  installerCompany?: string
  clientCompany?: string
  reference?: string
  street?: string
  postalCode?: string
  city?: string
  country?: string
  startTime: string
  endTime: string
  originalStartTime?: string | null
  contactName?: string
  contactPhone?: string
  contactEmail?: string
  overnight?: boolean
  priority?: number
  plt?: boolean
  development?: boolean
  description?: string
  contractId?: string
  assignment?: boolean
  billingNotes?: string
  createdBy?: string
  createdAt?: string
  updatedBy?: string
  updatedAt?: string
  status: 'scheduled' | 'completed'
  location: {
    street?: string
    postalCode?: string
    city?: string
    country?: string
    locationDisplay?: string
  }
  technicianId?: number
}

type LegacyRow = {
  id: number | string
  einsatz?: string
  anlagenbauer?: string
  auftraggeber?: string
  kommission?: string
  strasse?: string
  plz?: string
  ort?: string
  land?: string
  termin_von: string | Date | number
  termin_bis: string | Date | number
  ursprungstermin?: string | Date | number | null
  ansprechpartner?: string
  telefon?: string
  email?: string
  uebernachtung?: boolean | number | string
  prio?: boolean | number | string
  plt?: boolean | number | string
  entwicklung?: boolean | number | string
  info?: string
  vertrag?: string
  vergabe?: boolean | number | string
  rechnung_bearbeitung?: string
  ins_user?: string
  ins_date?: string | Date | number
  upd_user?: string
  upd_date?: string | Date | number
  personalnr?: number | string
}

export class AppointmentsService {
  // Anzahl Tage in die Zukunft (inkl.) für Listenabfrage
  private static readonly LOOKAHEAD_DAYS = 7
  private static readonly ONE_HOUR_MS = 60 * 60 * 1000
  private static readonly ONE_DAY_MS = 24 * 60 * 60 * 1000

  // Test-Modus (Fake-Daten statt DB)
  private isFakeLegacySource(): boolean {
    return process.env.TEST_USE_FAKE_LEGACY === '1'
  }

  // Status anhand Endzeit bestimmen
  private deriveStatus(endIso: string): 'scheduled' | 'completed' {
    return new Date(endIso).getTime() > Date.now() ? 'scheduled' : 'completed'
  }

  // Mapping von Legacy-Zeile in internes Appointment-Modell.
  private mapRow(legacy: LegacyRow, technicianId?: number): Appointment { 
    const startIso = this.toIso(legacy.termin_von)
    const endIso = this.toIso(legacy.termin_bis)
    const originalStartIso = legacy.ursprungstermin ? this.toIso(legacy.ursprungstermin) : null
    return {
      id: Number(legacy.id),
      title: legacy.einsatz ?? '',
      installerCompany: legacy.anlagenbauer,
      clientCompany: legacy.auftraggeber,
      reference: legacy.kommission,
      street: legacy.strasse,
      postalCode: legacy.plz,
      city: legacy.ort,
      country: legacy.land,
      startTime: startIso,
      endTime: endIso,
      originalStartTime: originalStartIso,
      contactName: legacy.ansprechpartner,
      contactPhone: legacy.telefon,
      contactEmail: legacy.email,
      overnight: this.toOptionalBool(legacy.uebernachtung),
      priority: Number(legacy.prio),
      plt: this.toOptionalBool(legacy.plt),
      development: this.toOptionalBool(legacy.entwicklung),
      description: legacy.info,
      contractId: legacy.vertrag,
      assignment: this.toOptionalBool(legacy.vergabe),
      billingNotes: legacy.rechnung_bearbeitung,
      createdBy: legacy.ins_user,
      createdAt: legacy.ins_date ? this.toIso(legacy.ins_date) : undefined,
      updatedBy: legacy.upd_user,
      updatedAt: legacy.upd_date ? this.toIso(legacy.upd_date) : undefined,
      status: this.deriveStatus(endIso),
      location: {
        street: legacy.strasse,
        postalCode: legacy.plz,
        city: legacy.ort,
        country: legacy.land,
        locationDisplay: this.buildLocationDisplay(legacy),
      },
      technicianId,
    }
  }

  // ISO-Konvertierung, Fehler bei ungültigem Datum
  private toIso(v: unknown): string {
    const date = typeof v === 'string' || v instanceof Date ? new Date(v as string | Date) : new Date(Number(v))
    if (isNaN(date.getTime())) {
      throw new Error(`Invalid date value: ${v}`)
    }
    return date.toISOString()
  }

  // Optionales Boolean-Feld parsen
  private toOptionalBool(v: unknown): boolean | undefined {
    if (v === null || v === undefined) return undefined
    if (typeof v === 'boolean') return v
    const asNumber = Number(v)
    if (!Number.isNaN(asNumber)) return asNumber !== 0
    const asString = String(v).toLowerCase()
    return asString === 'true' || asString === 'y' || asString === 'yes'
  }

  // Kompakte Standortanzeige bauen
  private buildLocationDisplay(row: LegacyRow): string | undefined {
    const parts = [row.strasse, row.plz && row.ort ? `${row.plz} ${row.ort}` : (row.plz || row.ort), row.land]
    const filtered = parts.filter(Boolean)
    return filtered.length ? filtered.join(', ') : undefined
  }

  // Personalnummer des Users holen
  private async fetchPersonalNumber(userId: number): Promise<string | null> {
    const pool = await getMysqlPool()
    const [rows] = await pool.query<RowDataPacket[]>(
      'SELECT personalnr FROM users WHERE id = ? LIMIT 1',
      [userId]
    )
    const first = rows[0] as unknown as { personalnr?: string | null }
    const personalNr = first?.personalnr ?? null
    return personalNr && String(personalNr).trim().length > 0 ? String(personalNr) : null
  }


  // Liste von Einsätzen der nächsten LOOKAHEAD_DAYS Tage (inkl. heute).
  async list(userId: number): Promise<Appointment[]> {
    if (this.isFakeLegacySource()) {
      return this.buildFakeRows(userId)
    }

    const pool = await getMysqlPool()
    const personalNumber = await this.fetchPersonalNumber(userId)
    if (!personalNumber) return [] // Keine Zuordnung / Berechtigung

    // Zeitfenster: Heute 00:00 Lokal bis (LOOKAHEAD_DAYS + 1) * 00:00 (exklusiv)
    const nowLocal = new Date()
    const startOfToday = new Date(nowLocal.getFullYear(), nowLocal.getMonth(), nowLocal.getDate())
    const endExclusive = new Date(startOfToday.getTime() + (AppointmentsService.LOOKAHEAD_DAYS + 1) * AppointmentsService.ONE_DAY_MS)

    const params = [personalNumber, startOfToday, endExclusive]
    const sql = `
      SELECT 
        se.id, se.einsatz, se.anlagenbauer, se.auftraggeber, se.kommission, se.strasse, se.plz, se.ort, se.land,
        se.termin_von, se.termin_bis, se.ursprungstermin, se.ansprechpartner, se.telefon, se.email,
        se.uebernachtung, se.prio, se.plt, se.entwicklung, se.info, se.vertrag, se.vergabe, se.rechnung_bearbeitung,
        se.ins_user, se.ins_date, se.upd_user, se.upd_date
      FROM serviceeinsatz se
      INNER JOIN serviceeinsatz_techniker st ON st.serviceeinsatz = se.id
      WHERE st.techniker = ?
        AND se.termin_von >= ?
        AND se.termin_von < ?
      ORDER BY se.termin_von ASC
    `

    return await this.retry(async () => {
      const [rows] = await pool.query<RowDataPacket[]>(sql, params)
      const uniqueIds = new Set<number>()
      const appointments: Appointment[] = []
      for (const legacyRow of (rows as unknown as LegacyRow[])) {
        const numericId = Number(legacyRow.id as number)
        if (uniqueIds.has(numericId)) continue // Duplikate vermeiden
        uniqueIds.add(numericId)
        appointments.push(this.mapRow(legacyRow, userId))
      }
      return appointments
    })
  }

  // Einzeltermin holen; null wenn nicht gefunden / keine Zuordnung
  async getById(userId: number, id: number): Promise<Appointment | null> {
    if (this.isFakeLegacySource()) {
      return id === 101 ? this.buildFakeRows(userId)[0] : null
    }

    const pool = await getMysqlPool()
    const personalNumber = await this.fetchPersonalNumber(userId)
    if (!personalNumber) return null

    const sql = `
      SELECT 
        se.id, se.einsatz, se.anlagenbauer, se.auftraggeber, se.kommission, se.strasse, se.plz, se.ort, se.land,
        se.termin_von, se.termin_bis, se.ursprungstermin, se.ansprechpartner, se.telefon, se.email,
        se.uebernachtung, se.prio, se.plt, se.entwicklung, se.info, se.vertrag, se.vergabe, se.rechnung_bearbeitung,
        se.ins_user, se.ins_date, se.upd_user, se.upd_date
      FROM serviceeinsatz se
      INNER JOIN serviceeinsatz_techniker st ON st.serviceeinsatz = se.id
      WHERE st.techniker = ? AND se.id = ?
      LIMIT 1
    `
    const params = [personalNumber, id]
    return await this.retry(async () => {
      const [rows] = await pool.query<RowDataPacket[]>(sql, params)
      const arr = rows as unknown as LegacyRow[]
      if (!arr.length) return null
      return this.mapRow(arr[0], userId)
    })
  }

  // Einheitliches Fake-Datenset (Test / lokale Nutzung)
  private buildFakeRows(userId: number): Appointment[] {
    const now = new Date()
    const end = new Date(now.getTime() + AppointmentsService.ONE_HOUR_MS)
    const fakeRows: LegacyRow[] = [
      {
        id: 101,
        einsatz: 'Wärmepumpe installieren',
        termin_von: now.toISOString(),
        termin_bis: end.toISOString(),
        strasse: 'Hauptstraße 1',
        plz: '12345',
        ort: 'Berlin',
        land: 'DE',
      },
    ]
    return fakeRows.map(r => this.mapRow(r, userId))
  }

  // Einfache 1x Retry-Logik
  private async retry<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation()
    } catch (error) {
      console.warn('Database operation failed, retrying once...', error)
      return await operation()
    }
  }
}

export default AppointmentsService
