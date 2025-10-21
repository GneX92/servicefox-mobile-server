#!/usr/bin/env node
/* eslint-env node */
import 'dotenv/config.js'
/* global process */
import { SignJWT } from 'jose'
import { Buffer } from 'node:buffer'

const secret = Buffer.from(process.env.JWT_PRIVATE_KEY || 'dev-secret', 'utf8')
// WARNING: Default 'dev-secret' is for development only. Set JWT_PRIVATE_KEY in production.
const iss = process.env.JWT_ISS || 'servicefox'
const aud = process.env.JWT_AUD || 'servicefox-mobile'
const sub = process.env.JWT_SUB || '1'
const roles = (process.env.JWT_ROLES || 'technicians')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
const email = process.env.JWT_EMAIL || 'dev@example.com'
const sid = process.env.JWT_SID || 'dev-session'
const ttl = Number(process.env.JWT_ACCESS_TTL || 1800)

try {
const now = Math.floor(Date.now() / 1000)
const token = await new SignJWT({ email, roles, sid })
  .setProtectedHeader({ alg: 'HS256' })
  .setIssuer(iss)
  .setAudience(aud)
  .setSubject(sub)
  .setIssuedAt(now)
  .setExpirationTime(now + ttl)
  .sign(secret)

process.stdout.write(token)
} catch (error) {
  process.stderr.write(`Failed to generate JWT: ${error?.message || error}\n`)
  process.exit(1)
}
