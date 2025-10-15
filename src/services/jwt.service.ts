import { SignJWT, jwtVerify, type JWTPayload } from 'jose'
import { loadConfig } from '../lib/config.js'

export interface JwtClaims {
  sub: string
  sid: string
  email: string
  roles: string[]
}

export class JwtService {
  private secret: Uint8Array
  private iss: string
  private aud: string
  private accessTtlSec: number

  constructor() {
    const cfg = loadConfig()
    this.secret = new TextEncoder().encode(cfg.jwt.privateKey)
    this.iss = cfg.jwt.iss
    this.aud = cfg.jwt.aud
    this.accessTtlSec = cfg.jwt.accessTtlSec
  }

  async signAccess(claims: JwtClaims): Promise<string> {
    const now = Math.floor(Date.now() / 1000)
    return await new SignJWT({ email: claims.email, roles: claims.roles, sid: claims.sid })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(this.iss)
      .setAudience(this.aud)
      .setSubject(claims.sub)
      .setIssuedAt(now)
      .setExpirationTime(now + this.accessTtlSec)
      .sign(this.secret)
  }

  async verifyAccess(token: string): Promise<JWTPayload & { sid?: string }> {
    const { payload } = await jwtVerify(token, this.secret, {
      issuer: this.iss,
      audience: this.aud,
    })
    return payload as JWTPayload & { sid?: string }
  }
}

export default JwtService
