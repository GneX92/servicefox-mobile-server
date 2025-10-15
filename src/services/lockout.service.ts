import FailedLoginCounterModel from '../models/failed-login-counter.js'

export class LockoutService {
  private model = new FailedLoginCounterModel()
  private windowSec = 30 * 60
  private threshold = 20
  private lockoutSec = 30 * 60

  isLocked(email: string, ip: string): boolean {
    const rec = this.model.get(email, ip)
    if (!rec) return false
    if (!rec.locked_until) return false
    return new Date(rec.locked_until).getTime() > Date.now()
  }

  recordFailure(email: string, ip: string) {
    return this.model.increment(email, ip, this.windowSec, this.threshold, this.lockoutSec)
  }

  clear(email: string, ip: string) {
    this.model.clear(email, ip)
  }
}

export default LockoutService
