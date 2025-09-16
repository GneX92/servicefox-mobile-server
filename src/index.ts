import 'dotenv/config'
import { createServer } from './api/server'
import { loadConfig } from './lib/config'

async function main() {
  const app = await createServer()
  const port = Number(process.env.PORT || 3000)
  const host = process.env.HOST || '0.0.0.0'
  const fakeLegacy = process.env.TEST_USE_FAKE_LEGACY === '1'
  const cfg = loadConfig()
  await app.listen({ port, host })
  app.log.info({ port, host }, 'Server listening')
  app.log.info({ fakeLegacy }, `Legacy user source: ${fakeLegacy ? 'FAKE (built-in test user)' : 'MySQL'}`)
  if (!fakeLegacy) {
    app.log.info({ host: cfg.legacyDb.host, port: cfg.legacyDb.port, database: cfg.legacyDb.database }, 'Legacy MySQL config')
  }
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
