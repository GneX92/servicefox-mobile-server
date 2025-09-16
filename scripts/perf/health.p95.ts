import { createServer } from '../../src/api/server'

async function run() {
  const app = await createServer()
  const port = 0
  const address = await app.listen({ port })
  const url = typeof address === 'string' ? address : `http://localhost:${(address as any).port}`
  const target = `${url}/api/health`

  const samples = 100
  const times: number[] = []
  for (let i = 0; i < samples; i++) {
    const start = performance.now()
    const res = await fetch(target)
    await res.json()
    times.push(performance.now() - start)
  }

  times.sort((a, b) => a - b)
  const p95 = times[Math.floor(samples * 0.95) - 1]
  const p50 = times[Math.floor(samples * 0.5) - 1]
  // eslint-disable-next-line no-console
  console.log(`p50=${p50.toFixed(2)}ms p95=${p95.toFixed(2)}ms over ${samples} reqs`)

  await app.close()
}

run().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e)
  process.exit(1)
})
