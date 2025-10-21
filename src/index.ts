import 'dotenv/config.js'
import { createServer } from './api/server.js'
import { loadConfig } from './lib/config.js'

async function main() {
  const app = await createServer({
    tls: {
      key: process.env.TLS_KEY_PATH,
      cert: process.env.TLS_CERT_PATH
    }
  })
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
   
  console.error(err)
  process.exit(1)
})
