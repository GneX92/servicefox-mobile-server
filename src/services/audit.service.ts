import AuditEventModel, { AuditEvent, AuditEventType } from '../models/audit-event'

export class AuditService {
  private model = new AuditEventModel()

  append(event: Omit<AuditEvent, 'ts'> & { ts?: string }) {
    const ev: AuditEvent = { ts: event.ts ?? new Date().toISOString(), ...event }
    this.model.append(ev)
  }

  purgeOlderThanDays(days: number) {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
    this.model.purgeOlderThan(cutoff)
  }
}

export default AuditService
