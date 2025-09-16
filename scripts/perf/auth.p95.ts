import { createServer } from '../../src/api/server'

async function run() {
  process.env.SQLITE_PATH = ':memory:'
  process.env.TEST_USE_FAKE_LEGACY = '1'
  const app = await createServer()
  const port = 0
  const address = await app.listen({ port })
  const url = typeof address === 'string' ? address : `http://localhost:${(address as any).port}`
  const target = `${url}/v1/auth/login`

  const samples = 50
  const times: number[] = []
  for (let i = 0; i < samples; i++) {
    const start = performance.now()
    const res = await fetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'user@example.com', password: 'secret' }),
    })
    await res.json().catch(() => null)
    times.push(performance.now() - start)
  }

  times.sort((a, b) => a - b)
  const p95 = times[Math.floor(samples * 0.95) - 1]
  const p50 = times[Math.floor(samples * 0.5) - 1]
  // eslint-disable-next-line no-console
  console.log(`auth login p50=${p50.toFixed(2)}ms p95=${p95.toFixed(2)}ms over ${samples} reqs`)

  if (p95 > 200) {
    // eslint-disable-next-line no-console
    console.warn('WARNING: p95 exceeds 200ms threshold (excluding legacy latency)')
  }

  await app.close()
}

run().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e)
  process.exit(1)
})
