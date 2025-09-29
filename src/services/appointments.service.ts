/* eslint-env node */
import { getMysqlPool } from '../lib/mysql'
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
  priority?: boolean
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
  private isFake() {
    return process.env.TEST_USE_FAKE_LEGACY === '1'
  }

  private deriveStatus(endIso: string): 'scheduled' | 'completed' {
    return new Date(endIso).getTime() > Date.now() ? 'scheduled' : 'completed'
  }

  private mapRow(r: LegacyRow, technicianId?: number): Appointment {
    const start = this.toIso(r.termin_von)
    const end = this.toIso(r.termin_bis)
    const originalStart = r.ursprungstermin ? this.toIso(r.ursprungstermin) : null
    return {
      id: Number(r.id),
  title: r.einsatz ?? '',
  installerCompany: r.anlagenbauer,
  clientCompany: r.auftraggeber,
  reference: r.kommission,
  street: r.strasse,
  postalCode: r.plz,
  city: r.ort,
  country: r.land,
      startTime: start,
      endTime: end,
      originalStartTime: originalStart,
  contactName: r.ansprechpartner,
  contactPhone: r.telefon,
  contactEmail: r.email,
      overnight: this.toBool(r.uebernachtung),
      priority: this.toBool(r.prio),
      plt: this.toBool(r.plt),
      development: this.toBool(r.entwicklung),
  description: r.info,
  contractId: r.vertrag,
      assignment: this.toBool(r.vergabe),
  billingNotes: r.rechnung_bearbeitung,
  createdBy: r.ins_user,
      createdAt: r.ins_date ? this.toIso(r.ins_date) : undefined,
  updatedBy: r.upd_user,
      updatedAt: r.upd_date ? this.toIso(r.upd_date) : undefined,
      status: this.deriveStatus(end),
      location: {
  street: r.strasse,
  postalCode: r.plz,
  city: r.ort,
  country: r.land,
        locationDisplay: this.buildLocationDisplay(r),
      },
      technicianId,
    }
  }

  private toIso(v: unknown): string {
    const d = typeof v === 'string' || v instanceof Date ? new Date(v as string | Date) : new Date(Number(v))
    if (isNaN(d.getTime())) {
      throw new Error(`Invalid date value: ${v}`)
    }
    return d.toISOString()
  }

  private toBool(v: unknown): boolean | undefined {
    if (v === null || v === undefined) return undefined
    if (typeof v === 'boolean') return v
    const n = Number(v)
    if (!Number.isNaN(n)) return n !== 0
    const s = String(v).toLowerCase()
    return s === 'true' || s === 'y' || s === 'yes'
  }

  private buildLocationDisplay(r: LegacyRow): string | undefined {
    const parts = [r.strasse, r.plz && r.ort ? `${r.plz} ${r.ort}` : (r.plz || r.ort), r.land]
    const filtered = parts.filter(Boolean)
    return filtered.length ? filtered.join(', ') : undefined
  }

  private async getPersonalNr(userId: number): Promise<string | null> {
    const p = await getMysqlPool()
    const [rows] = await p.query<RowDataPacket[]>(
      'SELECT personalnr FROM users WHERE id = ? LIMIT 1',
      [userId]
    )
    const r = rows[0] as unknown as { personalnr?: string | null }
    const pn = r?.personalnr ?? null
    return pn && String(pn).trim().length > 0 ? String(pn) : null
  }

  async list(userId: number): Promise<Appointment[]> {
    if (this.isFake()) {
      const now = new Date()
      const end = new Date(now.getTime() + 60 * 60 * 1000)
  const rows: LegacyRow[] = [
        {
          id: 101,
          einsatz: 'Install heat pump',
          termin_von: now.toISOString(),
          termin_bis: end.toISOString(),
          strasse: 'Main St 1',
          plz: '12345',
          ort: 'Berlin',
          land: 'DE',
        },
      ]
      return rows.map((r) => this.mapRow(r, userId))
    }

    const p = await getMysqlPool()
    const personalnr = await this.getPersonalNr(userId)
    if (!personalnr) return []
    // Range: start of today (local) through end of day 7 days ahead (exclusive upper bound)
    const now = new Date()
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    // Exclusive upper bound: start of the day after the 7th day ahead to include the full 7th day
    const endExclusive = new Date(startOfToday.getTime() + 8 * 24 * 60 * 60 * 1000)
    const params = [personalnr, startOfToday, endExclusive]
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
      ORDER BY se.termin_von DESC
    `
    return await this.retry(async () => {
      const [rows] = await p.query<RowDataPacket[]>(sql, params)
      const seen = new Set<number>()
      const mapped: Appointment[] = []
      for (const r of (rows as unknown as LegacyRow[])) {
        const id = Number(r.id as number)
        if (seen.has(id)) continue
        seen.add(id)
        mapped.push(this.mapRow(r, userId))
      }
      return mapped
    })
  }

  async getById(userId: number, id: number): Promise<Appointment | null> {
    if (this.isFake()) {
      if (id === 101) {
        const now = new Date()
        const end = new Date(now.getTime() + 60 * 60 * 1000)
        return this.mapRow(
          { id, einsatz: 'Install heat pump', termin_von: now.toISOString(), termin_bis: end.toISOString() },
          userId
        )
      }
      return null
    }

    const p = await getMysqlPool()
    const personalnr = await this.getPersonalNr(userId)
    if (!personalnr) return null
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
    const params = [personalnr, id]
    return await this.retry(async () => {
      const [rows] = await p.query<RowDataPacket[]>(sql, params)
      const arr = rows as unknown as LegacyRow[]
      if (!arr.length) return null
      return this.mapRow(arr[0], userId)
    })
  }

  private async retry<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn()
    } catch (error) {
      console.warn('Database operation failed, retrying once...', error)
      return await fn()
    }
  }
}

export default AppointmentsService
