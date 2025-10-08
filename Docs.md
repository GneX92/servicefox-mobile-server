# Servicefox Mobile Server – Entwickler-Dokumentation (Onboarding)

> Stand: 08.10.2025
>
> Tech-Stack: Node.js 22 (ESM), TypeScript 5.9, Fastify 5, Pino, MySQL (Legacy, read-only), SQLite (Sessions / Audit / Push / Poller-State), JWT (jose), bcrypt, Expo Push, Rate Limiting.

---

## Inhaltsverzeichnis

1. Überblick & Ziele
2. Architektur & Laufzeitkomponenten
3. Projektstruktur
4. Start, Build, Tests, Qualitäts-Checks
5. Umgebung / Konfiguration (.env Variablen)
6. Authentifizierung & Sessions
7. Datenquellen & Persistenzschichten
8. Routen & API Endpunkte (Kurzreferenz)
9. Services (Domänenlogik)
10. Push-Benachrichtigungen
11. Serviceeinsatz-Poller (Delta-Erkennung + Push)
12. Fehler- & Sicherheitsaspekte
13. Logging & Observability
14. Rate Limiting
15. Teststrategie & Fake-Modi
16. Typische Entwicklungs-Workflows
17. Guidelines / Coding Conventions
18. Häufige Probleme & Troubleshooting
19. Nächste Ausbaustufen (Ideen / Backlog‑Hinweise)

---

## 1. Überblick & Ziele

Die Anwendung stellt eine Backend-API für eine mobile App bereit. Schwerpunkte:

- Sichere Authentifizierung gegen ein Legacy-User-Datenbank (MySQL) mit rollenbasierter Freigabe.
- Verwaltung von Sessions & Refresh Token Rotation in SQLite.
- Termin-/Einsatz-Daten ("serviceeinsatz") lesend aus Legacy-MySQL, Mapping auf modernes JSON Modell.
- Near-Realtime Push-Benachrichtigungen über einen Poller, der Änderungen (Create/Update/Delete) erkennt und Expo Push Messages verschickt.
- Klare Trennung zwischen HTTP-Routen (REST) und Geschäftslogik in Services.
- Fokus auf Testbarkeit (Unit, Integration, Contract) und deterministische Fake-Modi für CI.

---

## 2. Architektur & Laufzeitkomponenten

Hauptelemente:

- Fastify Server (`createServer`) als HTTP Layer.
- Auth Layer: JWT (HS256) Signatur; Refresh Tokens gespeichert gehasht + salted.
- Legacy MySQL (read‑only) für Nutzer + Termine (Tabellen: `users`, `serviceeinsatz`, `serviceeinsatz_techniker`).
- SQLite (Datei `data/auth.db` per default) für Sessions, fehlgeschlagene Logins, Audit Events, Push Tokens, Poller-State.
- Serviceeinsatz-Poller periodisch: liest MySQL-Änderungen, persistiert Snapshot + sendet Push.
- Push Service (Expo) mit lokalem Token-Store & Revocations.
- Konfiguration via `loadConfig()` und ENV Variablen.

Login Flow:

1. /v1/auth/login -> User Lookup -> Passwortprüfung -> Rollen-Mapping -> Session + Tokens -> Audit Event.
2. /v1/auth/refresh -> Refresh Token Rotation -> neues Access/Refresh.

Appointments Flow:

1. Access Token -> UserId -> personalnr -> Terminabfrage -> Mapping.

Poller Flow:

1. Änderungen lesen (INS/UPD > Snapshot).
2. Aggregation & Diff.
3. Push pro Techniker bei relevanter Änderung.
4. Snapshot aktualisieren + Deletions erkennen.

---

## 3. Projektstruktur

```text
src/
  index.ts                Einstiegspunkt
  api/server.ts           Server-Erstellung & Plugins
  api/routes/*.ts         HTTP Routen (auth, appointments, push, health)
  lib/                    Infrastruktur (config, mysql, sqlite, health)
  services/               Domänenlogik & Integrationen
  models/                 Data-Access über SQLite Tabellen
  tests/                  unit / integration / contract
scripts/                  Utility, Performance, Diagnose
specs/                    Fach-/API-Spezifikationen (OpenAPI)
```

---

## 4. Start, Build, Tests, Qualitäts-Checks

Scripts (aus `package.json`):

- Entwicklung: `pnpm dev`
- Build: `pnpm build`
- Start (prod): `pnpm start` (nach Build)
- Tests: `pnpm test`
- Lint: `pnpm lint`
- Format: `pnpm format`
- SQLite init: `pnpm db:init`

Erstes Setup:

1. `pnpm install`
2. (Optional) `.env` anlegen / anpassen
3. `pnpm db:init`
4. `pnpm dev`
5. Tests: `pnpm test`

---

## 5. Umgebung / Konfiguration (.env Variablen)

Wichtige Variablen (Defaults in `src/lib/config.ts`):

- PORT / HOST
- SQLITE_PATH (Default `./data/auth.db`)
- RATE_LIMIT_RPM (Default 100)
- ALLOWED_ROLES (CSV)
- ROLE_MAP (JSON Mapping groupid->role)
- JWT_ISS / JWT_AUD / JWT_ACCESS_TTL / JWT_REFRESH_TTL / JWT_PRIVATE_KEY
- LEGACY_DB_HOST / PORT / USER / PASS / NAME
- LEGACY_DB_SSL[...]
- PUSH_ENABLED / PUSH_DRY_RUN
- SERVICEEINSATZ_POLLER_ENABLED / (SERVICEEINSATZ_POLLER_INTERVAL_MS / BATCH_SIZE / START_DELAY_MS)
- TEST_USE_FAKE_LEGACY=1 (Fake User & Fake Appointments, Poller off)
- LOG_LEVEL
- EXPO_ACCESS_TOKEN (optional)

Änderungen an ROLE_MAP & ALLOWED_ROLES beeinflussen Login-Autorisierung.

---

## 6. Authentifizierung & Sessions

Flow:

1. Login: Email + Passwort -> Legacy Lookup + bcrypt -> Rollenprüfung -> Session + Tokens.
2. Refresh: Session Lookup (sid Header + Refresh Token) -> Rotation.
3. Logout (einzelne Session) oder Logout-All.

Sessions (SQLite `sessions`):

- Refresh Token niemals im Klartext (SHA-256(token+salt)).
- Rotation Counter zur Wiederverwendungs-Erkennung.
- Max. 20 parallele aktive Sessions (konstante in Route).

Sicherheitsaspekte:

- Hash+Salt für Refresh Tokens.
- Einmalige Nutzbarkeit Refresh Token (Rotation).
- Audit Events für Login / Refresh.
- Lockout Service vorbereitet (Brute Force), noch nicht integriert.

Access Token Claims: `{ sub, sid, email, roles }` (HS256).

---

## 7. Datenquellen & Persistenzschichten

MySQL (read-only): `users`, `serviceeinsatz`, `serviceeinsatz_techniker`.

SQLite:

- `sessions`
- `audit_events`
- `failed_login_counters`
- `push_tokens`
- `serviceeinsatz_poll` (Cursor)
- `serviceeinsatz_state` (Snapshots)

Alle Tabellen werden idempotent erzeugt.

---

## 8. Routen & API Endpunkte (Kurzreferenz)

Health:

- GET /api/health -> 200 | 503

Auth:

- POST /v1/auth/login
- POST /v1/auth/refresh (Header: x-session-id)
- POST /v1/auth/logout
- POST /v1/auth/logout-all

Appointments (Bearer erforderlich):

- GET /appointments
- GET /appointments/:id

Push (Bearer erforderlich):

- POST /push/register
- DELETE /push/register
- DELETE /push/register/all
- GET /push/token/:token

---

## 9. Services (Domänenlogik)

- JwtService
- SessionService / SessionModel
- PasswordService
- AppointmentsService (Mapping + Retry + Fake-Modus)
- PushService (Token Store + Versand + Dry-Run)
- ServiceEinsatzPollerService (Delta & Push)
- AuditService (Append/Purge)
- LockoutService (Brute Force Counter)

---

## 10. Push-Benachrichtigungen

Register: Upsert Expo Token (Validierung über `Expo.isExpoPushToken`).

Versand:

- `sendToUser` -> Dry-Run wenn disabled oder keine Tokens.
- Chunking via Expo SDK.

Payload (serviceeinsatz):

- title ("Neuer Termin" | "Terminänderung" | "Termin entfernt")
- body (Einsatz | Kommission | Zeitspanne | optional "entfernt")
- data { appointmentId, action, type }

---

## 11. Serviceeinsatz-Poller (Delta-Erkennung + Push)

Ablauf:

1. Query Änderungen (INS/UPD > last_ts) mit Limit.
2. Aggregation pro Einsatz-ID (Techniker Set).
3. Diff gegen Snapshot -> relevante Änderungen -> Push.
4. Snapshot Update; Deletions im Fenster erkennen und "deleted" Push.

Optimierungspotential: Backoff, Batch Push, Metrics.

---

## 12. Fehler- & Sicherheitsaspekte

Security:

- Kein Klartext Refresh Token.
- Rate Limiting global (x-ratelimit-* Header).
- Rollenvalidierung beim Login.
- Audit Trail.
- CORS aktuell offen (origin reflection) -> Produktion härten.

Fehlerkonventionen:

- 401 unauthorized / invalid_token / invalid_credentials
- 403 not_allowed
- 409 max_sessions / token_reuse
- 503 unavailable / starting / unhealthy

---

## 13. Logging & Observability

- Pino Logger (LOG_LEVEL)
- Correlation: Header `x-correlation-id`
- Strukturierte Logs (JSON) geeignet für Aggregation.
- Health Endpoint minimal.

Erweiterung: strukturierte Fehlercodes.

---

## 14. Rate Limiting

`@fastify/rate-limit` – konfiguriert über RATE_LIMIT_RPM (Default 100/min). Erweiterbar für per-Route Policies oder Redis Cluster.

---

## 15. Teststrategie & Fake-Modi

Tests:

- unit: Services/Utils isoliert
- integration: Server + Fake Legacy Mode
- contract: Stabilität externer API Antworten

Fake Legacy Modus (`TEST_USE_FAKE_LEGACY=1`):

- Fake User (user\@example.com / secret)
- Fake Appointment (id=101)
- Poller deaktiviert
- MySQL Zugriffe verboten (Schutz)

---

## 16. Typische Entwicklungs-Workflows

Neue Route:

1. Service erweitern / erstellen.
2. Route Plugin anlegen & in `createServer` registrieren.
3. Tests (unit + integration + contract) ergänzen.

Config Änderung:

1. ENV in `config.ts` hinzufügen.
2. Doku + Tests aktualisieren.

Push Erweiterung: Formatter + neue Action, Tests für Push Payload.

---

## 17. Guidelines / Coding Conventions

- Logik in Services.
- Explizite Rückgabetypen bei exportierten Funktionen.
- Keine Secrets loggen.

---

## 18. Häufige Probleme & Troubleshooting

Login schlägt fehl (`invalid_credentials`): Hash Format prüfen ($2y$ -> Normalisierung).

Leere Appointment Liste: Keine `personalnr` oder Zeitfenster leer.

Keine Pushes: PUSH_ENABLED? Gültige Expo Tokens? Logs `push_send_*` prüfen.

Poller inaktiv: SERVICEEINSATZ_POLLER_ENABLED? Fake Mode aktiv?

Cursor hängt: In Dev `DELETE FROM serviceeinsatz_poll;` (nicht in Prod ohne Analyse!).

Rate Limit zu streng: RATE_LIMIT_RPM erhöhen oder differenzieren.

---

## 19. Nächste Ausbaustufen (Ideen / Backlog‑Hinweise)

- LockoutService in Auth Flow integrieren.
- OpenAPI / Error Code Harmonisierung.
- Pagination / Filter für Appointments.
- Event-Driven statt Polling (Database Trigger in MySQL).

Viel Erfolg!
