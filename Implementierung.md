# Implementierung des Backend-Systems

## 1. Einleitung

Die Implementierung des Backend-Systems erfolgte unter Berücksichtigung moderner Architekturprinzipien und Best Practices der Softwareentwicklung. Das Ziel war die Entwicklung einer skalierbaren, wartbaren und performanten Lösung, die als Schnittstelle zwischen einer bestehenden Legacy-Datenbank und einer mobilen Anwendung fungiert.

## 2. Technologie-Stack und Architekturentscheidungen

### 2.1 Runtime-Umgebung und Paketmanager

Als Laufzeitumgebung wurde Node.js in Version 22.19.0 eingesetzt, da diese Version Long-Term-Support bietet und damit eine stabile Grundlage für den produktiven Betrieb darstellt. Für das Dependency-Management kam pnpm zum Einsatz, welches durch seinen effizienten Umgang mit Festplattenspeicher und schnellere Installationszeiten überzeugt.

### 2.2 Web-Framework und Middleware

Als Web-Framework wurde Fastify gewählt, da es im Vergleich zu alternativen Lösungen eine deutlich höhere Performance bei der Request-Verarbeitung bietet. Die eingebaute Schema-Validierung und das Plugin-System ermöglichen eine modulare Architektur. Zur Absicherung gegen Denial-of-Service-Angriffe wurde ein Rate-Limiting-Mechanismus implementiert, der die Anzahl der Anfragen pro Zeiteinheit limitiert. Ein CORS-Handler ermöglicht den kontrollierten Zugriff durch Web-Clients unter Berücksichtigung der erforderlichen Security-Header.

### 2.3 Datenbankanbindung

Die Implementierung nutzt eine hybride Datenbankstrategie: MySQL dient als primäre Datenquelle für die bestehenden Legacy-Daten, während SQLite für transiente Session-Daten und den Poller-State verwendet wird. Diese Aufteilung ermöglicht eine klare Trennung zwischen lesbaren Legacy-Daten und schreibbaren Anwendungsdaten, wodurch Risiken für das Bestandssystem minimiert werden.

## 3. Architekturkonzept

### 3.1 Schichtenarchitektur

Die Anwendung folgt einer klassischen Schichtenarchitektur mit klarer Trennung zwischen API-Layer, Service-Layer und Data-Access-Layer. Die API-Schicht definiert die HTTP-Endpunkte und validiert eingehende Anfragen. Die Service-Schicht implementiert die Geschäftslogik und orchestriert Datenbankzugriffe. Der Data-Access-Layer abstrahiert die konkrete Datenbankanbindung und stellt typsichere Modelle bereit.

### 3.2 Dependency Injection und Konfigurationsmanagement

Sämtliche Umgebungsabhängigen Parameter werden zentral über ein Configuration-Modul verwaltet, welches Umgebungsvariablen validiert und typsichere Konfigurationsobjekte bereitstellt. Dieses Pattern ermöglicht eine einfache Anpassung des Systems an verschiedene Deployment-Umgebungen ohne Code-Änderungen.

## 4. Authentifizierungs- und Autorisierungssystem

### 4.1 JWT-basierte Authentifizierung

Das System implementiert eine moderne Token-basierte Authentifizierung mittels JSON Web Tokens. Es werden zwei Token-Typen eingesetzt: kurzlebige Access-Tokens für API-Anfragen und langlebige Refresh-Tokens für die Token-Erneuerung. Die Access-Tokens enthalten Claims wie Benutzer-ID, Session-ID, E-Mail-Adresse und Rollen-Informationen.

### 4.2 Session-Management

Für jede erfolgreiche Anmeldung wird eine Session-Entität in der SQLite-Datenbank persistiert. Diese Session enthält einen gehashten Refresh-Token, Metadaten wie User-Agent und Zeitstempel sowie einen Revocation-Status. Bei der Token-Rotation wird der alte Refresh-Token invalidiert und ein neuer Token generiert, wodurch Token-Diebstahl erschwert wird. Pro Benutzer ist die Anzahl paralleler Sessions limitiert, um Ressourcen-Erschöpfung zu verhindern.

### 4.3 Sicherheitsmechanismen

Passwörter werden mittels bcrypt gehasht, wobei ein adaptiver Cost-Factor verwendet wird. Das System implementiert einen Lockout-Mechanismus, der nach mehreren fehlgeschlagenen Login-Versuchen temporär die Authentifizierung für das betroffene Konto sperrt. Alle sicherheitsrelevanten Ereignisse werden in einem Audit-Log protokolliert.

## 5. Terminverwaltung

### 5.1 Datenmodell und Legacy-Mapping

Die Terminverwaltung abstrahiert die komplexe Legacy-Datenbankstruktur in ein modernes, typisiertes Domain-Model. Das Mapping berücksichtigt verschiedene Datentypen und transformiert Legacy-Zeitstempel in standardisierte ISO-8601-Formate. Fehlende oder inkonsistente Daten werden durch defensive Programmierung behandelt.

### 5.2 Filterung und Zeitfenster-Logik

Bei der Abfrage von Terminen wird ein konfigurierbares Zeitfenster angewendet, das standardmäßig sieben Tage in die Zukunft umfasst. Dies reduziert die Datenmenge und verbessert die Performance der mobilen Anwendung. Der Status eines Termins (geplant oder abgeschlossen) wird dynamisch basierend auf der Endzeit berechnet.

## 6. Push-Notification-System

### 6.1 Architektur

Das Push-System nutzt den Expo Push Service als Gateway für mobile Benachrichtigungen. Es werden Geräte-Tokens in der Datenbank registriert und bei Bedarf aktualisiert. Die Implementierung unterstützt einen Dry-Run-Modus für Testzwecke.

### 6.2 Batching und Fehlerbehandlung

Push-Nachrichten werden gebatched versendet, um die API-Limits des Expo-Services einzuhalten. Fehlerhafte Tokens werden protokolliert, aber die Verarbeitung wird nicht abgebrochen, um die Zustellbarkeit für andere Empfänger zu gewährleisten.

## 7. Change-Detection durch Polling

### 7.1 Polling-Mechanismus

Da das Legacy-System keine Event-basierten Benachrichtigungen unterstützt, wurde ein Polling-Service implementiert, der periodisch neue oder geänderte Datensätze erkennt. Der Service nutzt Zeitstempel-Vergleiche, um nur Delta-Updates zu verarbeiten.

### 7.2 State-Management

Der zuletzt verarbeitete Zeitstempel wird persistent in SQLite gespeichert, sodass nach einem Server-Neustart die Verarbeitung nahtlos fortgesetzt werden kann. Zusätzlich wird ein Snapshot aller relevanten Datensätze im konfigurierten Zeitfenster vorgehalten, um auch Löschungen erkennen zu können.

### 7.3 Benachrichtigungs-Logik

Bei Änderungen an Terminen werden die betroffenen Techniker identifiziert und Push-Benachrichtigungen ausgelöst. Die Nachrichtenkomposition erfolgt automatisiert und berücksichtigt verschiedene Änderungstypen (neu, modifiziert, gelöscht).

## 8. Monitoring und Observability

### 8.1 Health-Checks

Das System implementiert einen Health-Check-Endpunkt, der den Status der Anwendung und ihrer Abhängigkeiten überwacht. Während der Startphase antwortet der Endpoint mit Status "starting", nach erfolgreicher Initialisierung mit "healthy". Bei Problemen mit Abhängigkeiten wird "unhealthy" zurückgegeben.

### 8.2 Correlation-IDs

Jeder HTTP-Request erhält eine eindeutige Correlation-ID, die in Response-Headern zurückgegeben und in Logs protokolliert wird. Dies ermöglicht eine durchgängige Nachverfolgbarkeit von Anfragen über verteilte Systemkomponenten hinweg.

### 8.3 Strukturiertes Logging

Alle Log-Ausgaben erfolgen im strukturierten JSON-Format mittels Pino-Logger. Dies erleichtert die maschinelle Auswertung und Integration mit Log-Aggregations-Systemen. Der Log-Level ist über Umgebungsvariablen konfigurierbar.

## 9. Testing-Strategie

### 9.1 Test-Pyramide

Die Testabdeckung folgt dem Konzept der Test-Pyramide mit einer Basis aus Unit-Tests, einer mittleren Schicht aus Integrationstests und Contract-Tests an der Spitze. Unit-Tests validieren isolierte Komponenten wie Services und Utilities. Integrationstests prüfen das Zusammenspiel mehrerer Komponenten inklusive Datenbankzugriffen. Contract-Tests stellen sicher, dass die API-Spezifikation eingehalten wird.

### 9.2 Test-Umgebung

Für Tests wird ein eigener Server-Kontext initialisiert, der eine isolierte SQLite-Datenbank verwendet. Optional kann ein Fake-Legacy-Modus aktiviert werden, der Testdaten ohne MySQL-Zugriff bereitstellt. Dies ermöglicht schnelle und deterministisch wiederholbare Tests.

## 10. Build- und Deployment-Pipeline

### 10.1 TypeScript-Kompilierung

Der Quellcode ist in TypeScript verfasst und wird mittels TypeScript-Compiler in ausführbaren JavaScript-Code transformiert. Die strikte Typprüfung verhindert ganze Klassen von Laufzeitfehlern bereits zur Entwicklungszeit.

### 10.2 Code-Qualitätssicherung

ESLint wird zur statischen Code-Analyse eingesetzt, um Code-Smells und potenzielle Bugs zu identifizieren. Prettier sorgt für eine einheitliche Code-Formatierung im Team. Pre-Commit-Hooks über Husky stellen sicher, dass nur qualitätsgeprüfter Code ins Repository gelangt.

## 11. Performance-Optimierungen

### 11.1 Connection-Pooling

Für MySQL-Verbindungen wird Connection-Pooling eingesetzt, um den Overhead des Verbindungsaufbaus zu minimieren. Die Pool-Größe ist konfigurierbar und an die erwartete Last angepasst.

### 11.2 In-Memory-Caching

Häufig benötigte Daten wie Konfigurationswerte werden beim Start geladen und im Speicher gehalten. Der Poller-Service nutzt In-Memory-Datenstrukturen für die Änderungserkennung, um Datenbank-Roundtrips zu minimieren.

## 12. Fehlerbehandlung und Resilience

### 12.1 Graceful Shutdown

Das System implementiert Handler für Shutdown-Signale, die laufende Requests abschließen, Background-Services stoppen und Verbindungen ordnungsgemäß schließen. Dies verhindert Datenverlust bei Deployments.

### 12.2 Defensive Programmierung

An kritischen Stellen werden Eingabedaten validiert, Nullwerte geprüft und Typzusicherungen vorgenommen. Database-Queries verwenden parametrisierte Statements zur Vermeidung von SQL-Injection.

---

## Anhänge

Die folgenden Code-Auszüge und Diagramme illustrieren zentrale Implementierungsaspekte des Systems.

### Anhang A: System-Architektur

```mermaid
flowchart TB
    subgraph Client["Mobile Client"]
        App[Mobile App]
    end
    
    subgraph Backend["Backend Server"]
        API[API Layer<br/>Fastify Routes]
        Auth[Auth Service]
        Appt[Appointments Service]
        Push[Push Service]
        Session[Session Service]
        Poller[Poller Service]
    end
    
    subgraph Data["Data Layer"]
        SQLite[(SQLite<br/>Sessions, State)]
        MySQL[(MySQL<br/>Legacy Data)]
        Expo[Expo Push<br/>Service]
    end
    
    App -->|HTTP/REST| API
    API --> Auth
    API --> Appt
    API --> Push
    Auth --> Session
    Auth --> MySQL
    Session --> SQLite
    Appt --> MySQL
    Push --> Expo
    Poller -->|Poll| MySQL
    Poller --> SQLite
    Poller --> Push
    
    style Backend fill:#e1f5ff
    style Data fill:#fff4e1
    style Client fill:#f0f0f0
```

### Anhang B: Authentifizierungsfluss

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant AuthService
    participant SessionService
    participant JwtService
    participant DB
    
    Client->>API: POST /v1/auth/login<br/>{email, password}
    API->>AuthService: validate credentials
    AuthService->>DB: findLegacyUserByEmail()
    DB-->>AuthService: user data
    AuthService->>AuthService: verify password (bcrypt)
    AuthService->>SessionService: create session
    SessionService->>DB: persist session
    SessionService-->>AuthService: session data
    AuthService->>JwtService: signAccess(claims)
    JwtService-->>AuthService: accessToken
    AuthService-->>API: tokens + session
    API-->>Client: {accessToken, refreshToken, sessionId}
    
    Note over Client,DB: Token Refresh Flow
    
    Client->>API: POST /v1/auth/refresh<br/>{refreshToken}
    API->>SessionService: validate & rotate
    SessionService->>DB: update session
    SessionService-->>API: new tokens
    API-->>Client: {accessToken, refreshToken}
```

### Anhang C: Poller Change-Detection Ablauf

```mermaid
flowchart TD
    Start([Poller Start]) --> Init[Load Last Timestamp<br/>from SQLite]
    Init --> Wait[Wait Interval]
    Wait --> Query[Query MySQL:<br/>WHERE ins_date > lastTs<br/>OR upd_date > lastTs]
    Query --> HasRows{New Rows?}
    
    HasRows -->|Yes| Aggregate[Aggregate by ID<br/>Group Technicians]
    HasRows -->|No| CheckWindow
    
    Aggregate --> LoadState[Load Previous State<br/>from SQLite]
    LoadState --> Diff[Calculate Diff:<br/>Added/Modified/Deleted]
    
    Diff --> HasChanges{Changes?}
    HasChanges -->|Yes| Notify[Send Push<br/>Notifications]
    HasChanges -->|No| CheckWindow
    
    Notify --> Update[Update State<br/>in SQLite]
    Update --> SaveTs[Save New<br/>Timestamp]
    SaveTs --> Wait
    
    CheckWindow[Check Time Window<br/>7 Days Ahead] --> DetectDel{Deletions?}
    DetectDel -->|Yes| Notify
    DetectDel -->|No| Wait
```

### Anhang D: Server-Initialisierung

```typescript
export async function createServer(
  opts: CreateServerOptions = {}
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL || 'info' },
    genReqId: () => `req-${Math.random().toString(36).slice(2, 10)}`,
  })

  let state: StartupState = opts.startupState ?? 'healthy'

  // Correlation-ID für Request-Tracing
  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-correlation-id', String(req.id))
  })

  // Health-Check (unterstützt Starting/Healthy/Unhealthy)
  await app.register(healthRoutes, {
    getState: () => state,
    forceUnhealthy: !!opts.forceUnhealthy,
  })

  // CORS-Konfiguration für Mobile-Clients
  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Session-Id'],
    exposedHeaders: ['X-Correlation-Id'],
    credentials: false,
  })

  // Rate-Limiting zum Schutz vor DoS
  const cfg = loadConfig()
  await app.register(rateLimit, {
    max: cfg.rateLimitRpm,
    timeWindow: '1 minute',
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
    },
  })

  // Routen-Registrierung
  await app.register(authRoutes)
  await app.register(appointmentsRoutes)
  await app.register(pushRoutes)

  // Background-Poller initialisieren
  const poller = new ServiceEinsatzPollerService()
  poller.start()
  
  app.addHook('onClose', async () => {
    poller.stop()
  })

  await app.ready()
  return app
}
```

### Anhang E: Push-Service Implementierung

```typescript
export interface StoreTokenInput {
  userId: number
  token: string
  platform?: string
  deviceId?: string
}

export class PushService {
  private expo: Expo
  private pushConfig = loadConfig().push
  private db = getSqlite(loadConfig().sqlitePath)

  constructor() {
    this.expo = new Expo({ accessToken: process.env.EXPO_ACCESS_TOKEN })
    this.ensureSchema()
  }

  // Token-Registrierung mit Validierung
  storeToken(input: StoreTokenInput): void {
    const trimmedToken = (input.token || '').trim()
    if (!Expo.isExpoPushToken(trimmedToken)) {
      throw new InvalidExpoPushTokenError(trimmedToken)
    }
    
    const upsertStmt = this.db.prepare(`
      INSERT INTO push_tokens (user_id, expo_token, platform, device_id, last_seen_at, created_at)
      VALUES (@userId, @token, @platform, @deviceId, @ts, @ts)
      ON CONFLICT(expo_token) DO UPDATE SET
        user_id=excluded.user_id,
        platform=excluded.platform,
        device_id=excluded.device_id,
        last_seen_at=excluded.last_seen_at
    `)
    
    upsertStmt.run({
      userId: input.userId,
      token: trimmedToken,
      platform: input.platform,
      deviceId: input.deviceId,
      ts: Date.now(),
    })
  }

  // Sendet Nachricht an alle aktiven Tokens eines Nutzers
  async sendToUser(
    userId: number, 
    message: Omit<ExpoPushMessage, 'to'>
  ): Promise<{ tickets: ExpoPushTicket[]; count: number }> {
    if (!this.pushConfig.enabled) {
      return { dryRun: true, tickets: [] }
    }
    
    const tokens = this.listActiveTokens(userId)
    if (!tokens.length) {
      return { dryRun: true, tickets: [] }
    }
    
    return await this.send(tokens, message)
  }

  // Batching und Versand über Expo Push Service
  async send(
    tokens: string[], 
    message: Omit<ExpoPushMessage, 'to'>
  ): Promise<{ tickets: ExpoPushTicket[]; count: number }> {
    const validTokens = tokens.filter(t => Expo.isExpoPushToken(t))
    
    // Chunking gemäß Expo API-Limits
    const notificationChunks = this.expo.chunkPushNotifications(
      validTokens.map(t => ({ ...message, to: t }))
    )
    
    const tickets: ExpoPushTicket[] = []
    for (const chunk of notificationChunks) {
      if (this.pushConfig.dryRun) continue
      
      try {
        const chunkTickets = await this.expo.sendPushNotificationsAsync(chunk)
        tickets.push(...chunkTickets)
        
        const failures = chunkTickets.filter(t => t.status !== 'ok')
        if (failures.length) {
          console.warn('push_send_chunk_partial_failure', { 
            failures: failures.length, 
            size: chunk.length 
          })
        }
      } catch (err) {
        console.warn('push_send_failed', { 
          size: chunk.length, 
          error: (err as Error)?.message 
        })
      }
    }
    
    return { tickets, count: tickets.length }
  }
}
```
