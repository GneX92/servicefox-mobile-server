import { createServer } from './api/server'

async function main() {
  const app = await createServer()
  const port = Number(process.env.PORT || 3000)
  const host = process.env.HOST || '0.0.0.0'
  await app.listen({ port, host })
  app.log.info({ port, host }, 'Server listening')
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err)
  process.exit(1)
})
