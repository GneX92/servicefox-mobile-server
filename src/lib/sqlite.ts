import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'

let dbInstance: Database.Database | null = null

export function getSqlite(dbPath: string): Database.Database {
  if (dbInstance) return dbInstance
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  dbInstance = new Database(dbPath)
  dbInstance.pragma('journal_mode = WAL')
  dbInstance.pragma('synchronous = NORMAL')
  return dbInstance
}

export function closeSqlite() {
  if (dbInstance) {
    dbInstance.close()
    dbInstance = null
  }
}

export default getSqlite
