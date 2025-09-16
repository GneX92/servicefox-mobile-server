export type HealthStatus = 'healthy' | 'starting' | 'unhealthy'

export interface DependencyStatus {
  name: string
  ok: boolean
}

export interface HealthPayload {
  status: HealthStatus
  dependencies?: DependencyStatus[]
}

export function buildHealthPayload(status: HealthStatus): HealthPayload {
  if (status === 'healthy') {
    return { status }
  }
  if (status === 'starting') {
    return { status }
  }
  return {
    status: 'unhealthy',
    dependencies: [
      { name: 'db', ok: false },
      { name: 'queue', ok: true },
    ],
  }
}
