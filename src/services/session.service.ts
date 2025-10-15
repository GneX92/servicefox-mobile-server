import SessionModel, { Session } from '../models/session.js'

export class SessionService {
  private model = new SessionModel()

  countActive(userId: number): number {
    return this.model.getActiveByUser(userId).length
  }

  create(userId: number, refreshToken: string, ttlSec: number, userAgent?: string): Session {
    return this.model.create(userId, refreshToken, ttlSec, userAgent)
  }

  rotate(sid: string, newRefresh: string) {
    return this.model.rotate(sid, newRefresh)
  }

  revoke(sid: string) {
    this.model.revokeSid(sid)
  }

  revokeAll(userId: number) {
    this.model.revokeAll(userId)
  }

  findBySid(sid: string) {
    return this.model.getBySid(sid)
  }

  matches(s: Session, token: string) {
    return this.model.matches(s, token)
  }
}

export default SessionService
