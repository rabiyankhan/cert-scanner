# Cert Scanner — Technical Flow

An mTLS certificate monitoring dashboard. It tracks TLS server certificates and mTLS
client certificates across multiple environments and repos, detects renewals,
adapts its check frequency to how close a cert is to expiring, notifies on
renewal/expiry events, and exposes both a dashboard UI and an AI chat assistant
for querying live certificate state.

Built on Next.js 16 (App Router, Turbopack), React 19, PostgreSQL, and the
Anthropic API.

---

## 1. High-level architecture

A single Next.js process serves three things at once:

- **The web UI** — a React dashboard (client-rendered) for browsing certs.
- **The API** — Next.js route handlers (`app/api/**`) backing the UI and the
  chat assistant.
- **A background worker** — a `node-cron`-driven poller and a daily CT-log
  watcher, started once when the server boots (`instrumentation.ts`), living
  in the same process as the web server (no separate worker deployment).

```
┌─────────────────────────────────────────────────────────────────────┐
│                         Next.js server process                       │
│                                                                       │
│  instrumentation.ts (boot)                                          │
│    ├─ initDb()            → Postgres schema (idempotent)             │
│    ├─ startLogRotation()  → hourly log housekeeping                  │
│    └─ startScheduler()    → node-cron jobs                           │
│         ├─ daily 03:00:  poll due endpoints → runCheck()             │
│         └─ daily 06:00:  CT log watch (crt.sh) → may fast-track check│
│                                                                       │
│  app/api/*  (HTTP routes)          lib/*  (domain logic)              │
│    GET  /api/certs          ─────▶  db.ts (Postgres)                  │
│    GET  /api/certs/:id/history ──▶  db.ts                            │
│    POST /api/scan           ─────▶  runCheck.ts ─▶ certScanner.ts /   │
│    POST /api/agent          ─────▶  agent.ts        githubCertReader.ts│
│                                        │                              │
│  app/page.tsx + components/*          ▼                              │
│    (dashboard UI, polls /api/certs  fingerprint.ts → db.ts (append-   │
│     every 5 min)                     only history) → notifier.ts     │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 2. Configuration → endpoint list

**[config/endpoints.json](config/endpoints.json)** is the source of truth for what gets
monitored. It's a list of repo groups; each group can declare certs under
`sandbox`, `staging`, and `prod`, and each of those environments carries its
own optional `branch`:

```json
[
  {
    "repo": "org/repo",
    "branch": "main",
    "sandbox": {
      "branch": "develop",
      "certs": [
        { "label": "Sandbox Client", "certMonitorGithubPath": "certs/sandbox/client.pem" }
      ]
    },
    "staging": {
      "certs": [ { "label": "Staging Client 1", "certMonitorGithubPath": "certs/staging/a.pem" } ]
    },
    "prod": {
      "branch": "release",
      "certs": [ { "label": "Prod Client 1", "certMonitorGithubPath": "certs/prod/a.pem" } ]
    }
  }
]
```

**[lib/endpoints.ts](lib/endpoints.ts)** (`normalizeEndpointGroups`) flattens this into a
flat `EndpointConfig[]` (see **[lib/types.ts](lib/types.ts)**), one entry per cert:

- Resolves branch precedence per cert: environment-level `branch` → repo-level
  `branch` → (later) `GITHUB_BRANCH` env var → `"main"`.
- Generates a stable `id` by slugifying `repo-environment-label`
  (`buildEndpointId`), used everywhere downstream (DB rows, API responses,
  chat tool calls) to identify an endpoint.
- Every endpoint is tagged `monitoredCertType: 'client'` by default unless the
  entry (elsewhere) specifies `monitoredCertType` or a `serverUrl`, which
  triggers the TLS-scan path instead of the GitHub-fetch path (see §3).

The resulting `endpoints` array (`lib/endpoints.ts` bottom export) is a module-level
singleton computed once at import time — it's what the scheduler, the scan
API, and the chat agent all iterate over.

---

## 3. Fetching a certificate

An endpoint's certificate can come from two places, chosen by which fields
are set on its config:

### 3a. Live TLS handshake — **[lib/certScanner.ts](lib/certScanner.ts)**

Used when `endpoint.serverUrl` is set (server certs). `scanServerCert()` opens
a raw `tls.connect()` to the host:port with `rejectUnauthorized: false` (we
want to *see* the cert even if it's untrusted/self-signed/expired — that's
the whole point of a monitor), optionally presenting a client cert/key for
mTLS. It extracts `socket.getPeerCertificate(true)` and normalizes it into a
`RawCertData` shape.

Handles a specific edge case: strict mTLS servers sometimes close the
connection before the handshake fully completes once they reject the client
cert. On a socket `error`, it still tries to salvage a peer certificate from
the partial handshake before giving up.

### 3b. GitHub-hosted PEM — **[lib/githubCertReader.ts](lib/githubCertReader.ts)**

Used when the endpoint has a `certMonitorGithubPath` (monitor-only, no
private key needed) or a `clientCertGithubPath`/`clientKeyGithubPath` pair
(full client cert + key, needed to actually *present* the cert for mTLS).

`fetchFileFromGitHub()` hits the GitHub Contents API
(`/repos/{repo}/contents/{path}?ref={branch}`) with `GITHUB_TOKEN`, decodes
the base64 response. It tries a small list of branch candidates (the
resolved branch, then `develop`, then `main`) and distinguishes a genuinely
missing repo (fails fast, no point trying other branches) from a missing
*branch* on an otherwise-valid repo (falls through to the next candidate).

The fetched PEM is parsed with `node-forge`
(`parsePemClientCert`/`parsePemCertOnly`): decodes PEM blocks, pulls the
certificate (and key, if present), extracts subject/issuer CN & O (with a
composite fallback to C/O/OU if no CN is set), SANs, validity dates, serial
number, and re-encodes the cert to DER for fingerprinting.

---

## 4. Change detection & persistence

**[lib/fingerprint.ts](lib/fingerprint.ts)** — `computeFingerprint()` is one line:
SHA-256 over the cert's DER bytes. Two certs are "the same" iff their
fingerprints match; any renewal (even reusing the same key) produces a new
fingerprint because the signature/validity dates differ.

**[lib/db.ts](lib/db.ts)** stores certs in a single append-only `cert_records` table
in Postgres (`initDb()` creates it with `CREATE TABLE IF NOT EXISTS`, safe to
call on every boot). Key design point: **renewals don't overwrite** — the
current row for an endpoint+cert_type is flipped to `is_current = FALSE` and
a brand-new row is inserted, so `getCertHistory()` can return the full
renewal timeline for an endpoint. Indexes support the three access patterns
that matter: by endpoint, by (endpoint, cert_type, is_current), and by
`next_check_at` (partial index, `is_current = TRUE` only) for the poller.

---

## 5. Scheduling logic

**[lib/scheduleCalc.ts](lib/scheduleCalc.ts)** is pure and small, three functions:

- `nextCheckDate(validTo)` — adaptive interval based on days-to-expiry, i.e.
  the timestamp this function *computes and stores* in `next_check_at`:

  | Days to expiry | Computed next check |
  |---|---|
  | > 90 | 30 days |
  | 30–90 | 7 days |
  | ≤ 30 (including expired) | 1 day |

  Daily is the floor by design, not just by convention — the poll job (§6)
  that acts on `next_check_at` only ticks once a day, so a shorter computed
  interval couldn't actually be honored. Critical and expired certs are
  checked at most once daily, same as everything else in the ≤30-day
  bucket; the adaptive value only matters above that (it's what spaces out
  how many daily ticks pass before a healthier cert becomes "due" again).

- `certStatus(validTo)` — maps days-left to the display status:
  `expired` (≤0) / `critical` (≤14) / `warning` (≤90) / `valid` (>90).
- `daysLeft(validTo)` — the raw day count (can be negative).

**[lib/runCheck.ts](lib/runCheck.ts)** (`runCheck()`) is the per-endpoint,
per-cert-type orchestrator that ties §3–§5 together:

1. If the endpoint has a client cert on GitHub, fetch it first (may be
   reused as both the client-auth material *and*, if it's the thing being
   monitored, the subject of the check).
2. Fetch the relevant cert (TLS or GitHub, per §3) for the requested
   `certType`.
3. Compute the new fingerprint, compare to the stored current fingerprint
   (`getCurrentCert`) → `changed`.
4. If changed: `insertCert()` (rotates history), and if this wasn't the
   very first scan ever (`stored` existed), fire a `cert.renewed`
   notification.
5. If unchanged: `touchCert()` — just bumps `last_scanned`/`next_check_at`.
6. Regardless of change, if the cert is currently `critical` or `expired`,
   fire a `cert.expiry_critical` notification (so a cert that's been
   critical for a while keeps getting flagged, not just on the transition).

`runAllChecksForEndpoint()` runs both the server-cert check (if `serverUrl`
set) and the client/monitored-cert check (auto-detecting `server` vs
`client` from the filename when not explicit) for one endpoint — this is
what a manual "scan one" click triggers.

---

## 6. Background jobs — **[lib/scheduler.ts](lib/scheduler.ts)**

Started once via `startScheduler()` (guarded by a module-level
`schedulerStarted` flag so hot-reload/re-imports can't double-register the
cron jobs). Two `node-cron` jobs:

- **Poll job — `0 3 * * *` (daily, 03:00).** Queries `getDueEndpoints()`
  (certs whose `next_check_at <= now`), matches each against the in-memory
  `endpoints` map, and runs `runCheck()` for each due one via
  `Promise.allSettled` (one endpoint's failure doesn't stop the others).
  This is a single daily tick, so **24 hours is the finest granularity any
  cert can actually be checked at** — which is exactly what the adaptive
  schedule (§5) now computes as its floor for anything ≤30 days from
  expiry, including expired certs. Most days this tick is still mostly a
  no-op for any given cert (few certs are "due" on a given day), but it now
  runs at most once per cert per day rather than up to 96 times/day as the
  old 15-minute tick allowed.
- **CT-log watcher — `0 6 * * *` (daily, 06:00).** For every endpoint with a
  `serverUrl`, queries `crt.sh` (a public Certificate Transparency log
  search) for the most recently issued cert on that hostname. If the
  serial differs from what's stored, it calls `advanceCheckToNow()` —
  this doesn't fetch or store the new cert itself, it just makes the cert
  "due" for the *next* poll-job tick (03:00) instead of waiting for the
  adaptive schedule. Since the poll job is now daily, a renewal caught by
  this watcher is picked up on the following day's 03:00 run rather than
  within minutes, as it would have been under the old 15-minute poll.

---

## 7. Notifications — **[lib/notifier.ts](lib/notifier.ts)**

`notify(payload)` fans out to Slack (`SLACK_WEBHOOK_URL`) and a generic
webhook (`NOTIFICATION_WEBHOOK_URL`) in parallel via `Promise.allSettled` —
either, both, or neither can be configured; unset ones are silently skipped.
Slack messages are formatted as Block Kit attachments, color-coded green for
a renewal or red/amber for a critical/expiring cert.

---

## 8. Persistent logging — **[lib/logger.ts](lib/logger.ts)** / **[lib/logRotation.ts](lib/logRotation.ts)**

All server-side code logs through `logger.{log,info,warn,error,debug}`
instead of `console.*`. Each call appends one JSON-timestamped line to
`logs/app.log` (`fs.appendFileSync`).

`startLogRotation()` (started at boot, see §1) runs an hourly housekeeping
tick that:

1. **Rotates** `app.log` → `app-<ISO-timestamp>.log` once 24h have passed
   since the last rotation (tracked in `logs/.rotation-state.json`).
2. **Compresses** rotated backups to `.gz` once they're older than 48h
   (`zlib.gzipSync`), removing the plain-text copy.
3. **Deletes** `.gz` backups once they're older than the 7-day retention
   window.

---

## 9. API routes (`app/api/**`)

| Route | Method | Purpose |
|---|---|---|
| [app/api/certs/route.ts](app/api/certs/route.ts) | GET | All current certs, enriched with `label`/`repo`/`environment` (from config) and `days_left`/`status`/formatted `fingerprint` (computed), sorted critical→expired→warning→valid. |
| [app/api/certs/[id]/history/route.ts](app/api/certs/[id]/history/route.ts) | GET | Full renewal history for one endpoint id. |
| [app/api/scan/route.ts](app/api/scan/route.ts) | POST | Triggers `runAllChecksForEndpoint` for one endpoint (`{endpoint_id}` in body) or all of them; returns per-endpoint results plus scanned/changed/error counts. |
| [app/api/agent/route.ts](app/api/agent/route.ts) | POST | Chat with the AI assistant — see §10. |

---

## 10. AI chat assistant — **[lib/agent.ts](lib/agent.ts)**

`runAgent(messages)` implements Anthropic's standard tool-use loop: call the
model with the conversation + a fixed system prompt + a small tool
manifest, and if the model responds with `tool_use` blocks, execute them
locally and feed the results back as a `tool_result` message, repeating
until the model produces a plain text answer (`stop_reason === 'end_turn'`).

The model only ever gets access through four narrow tools
(`executeTool`) — it has **no direct DB or filesystem access**:

- `list_all_certs` — current cert records (enriched with status/days-left,
  fingerprint truncated for readability).
- `get_cert_history` — one endpoint's renewal timeline.
- `scan_endpoint` — triggers an immediate scan, bypassing the schedule.
- `list_endpoints` — configured endpoints (id/label/URL/has-client-cert).

This is a deliberate design constraint: the system prompt tells the model to
"always use the tools... never guess or make up values," and because the
tools are the *only* way it can see certificate data, that instruction is
backed by the architecture, not just the prompt.

---

## 11. Frontend

`app/page.tsx` is the dashboard shell (client component): fetches
`/api/certs` on mount and every 5 minutes, renders the header (logo, alert
ticker, scan-all button, theme toggle), a stat-card row (total/valid/
warning/critical/expired counts), and hands the cert list to `CertTable`.
Clicking a row opens `CertDetail`; a floating button toggles `AgentChat`.

- **[components/CertTable.tsx](components/CertTable.tsx)** — the main table. Provides:
  - A segmented-pill tab control filtering by days-to-expiry bucket (All /
    ≤30 days-Critical / ≤90 days-Warning / >90 days-Valid), each showing a
    live count.
  - A text filter (matches label, subject/issuer CN, cert type, repo).
  - Click-to-sort columns (Status/Endpoint/Subject CN/Issuer CN/Issued/
    Expires).
  - Rows grouped by repo → environment, each level independently
    collapsible.
  - **Resizable columns**: `table-layout: fixed` + a `<colgroup>` driven by
    a `colWidths` state map; each header (but the last) has an invisible
    drag handle wired to `mousedown`/`mousemove`/`mouseup` (state changes
    live in a `useRef`, one pair of `document`-level listeners registered
    once), clamped to an 80px minimum. Long cell content truncates with an
    ellipsis (native `title` tooltip shows the full value).
- **[components/CertDetail.tsx](components/CertDetail.tsx)** — slide-in drawer: subject/
  issuer/validity/identity fields, SAN list, a validity-remaining progress
  bar, and a fetched (`/api/certs/:id/history`) renewal timeline.
- **[components/StatusBadge.tsx](components/StatusBadge.tsx)** — the colored status pill
  (valid/warning/critical/expired), pulsing for critical/expired.
- **[components/AgentChat.tsx](components/AgentChat.tsx)** — floating chat widget, posts to
  `/api/agent`, renders suggested prompts when empty.
- **[components/ThemeToggle.tsx](components/ThemeToggle.tsx)** — light/dark switch. Uses
  `useSyncExternalStore` (not `useState`+`useEffect`) specifically to avoid a
  hydration mismatch: the server can't know the user's theme preference, so
  the hook's `getServerSnapshot` returns a fixed default and React
  reconciles to the real client value right after hydration, which is the
  React-documented pattern for exactly this "value only knowable on the
  client" scenario.

### Theming

`app/layout.tsx` inlines a tiny `next/script` (`beforeInteractive`) that
reads `localStorage.theme` (falling back to
`prefers-color-scheme`) and sets `<html data-theme="...">` **before** the
page paints, avoiding a flash of the wrong theme. `app/globals.css` defines
every color/spacing/shadow as a CSS variable under `:root[data-theme='dark']`
and `:root[data-theme='light']`; every component reads `var(--...)` rather
than hardcoding colors, so the whole UI re-themes for free when the
attribute flips.

---

## 12. Startup sequence

`instrumentation.ts` — Next.js's official hook for "run this once when the
server starts" — does, in order, guarded to only run in the Node.js runtime
(not edge):

1. `startLogRotation()` — begin the hourly log housekeeping tick.
2. `initDb()` — ensure the Postgres schema exists.
3. `startScheduler()` — register the two cron jobs from §6.

---

## 13. Environment variables

| Variable | Used by | Purpose |
|---|---|---|
| `DATABASE_URL` | `lib/db.ts` | Postgres connection string. |
| `GITHUB_TOKEN` | `lib/githubCertReader.ts` | Auth for the GitHub Contents API (read-only, contents scope). |
| `GITHUB_REPO` / `GITHUB_BRANCH` | `lib/githubCertReader.ts` | Fallback repo/branch when an endpoint doesn't specify its own. |
| `ANTHROPIC_API_KEY` | `lib/agent.ts` (via SDK) | Claude API access for the chat assistant. |
| `SLACK_WEBHOOK_URL` | `lib/notifier.ts` | Slack notifications (optional — skipped if unset). |
| `NOTIFICATION_WEBHOOK_URL` | `lib/notifier.ts` | Generic webhook notifications (optional). |

---

## 14. Data model summary

```
EndpointConfig (in-memory, from config/endpoints.json)
  id, label, repo?, branch?, environment?, serverUrl?,
  clientCertGithubPath?, clientKeyGithubPath?, certMonitorGithubPath?,
  monitoredCertType?

cert_records (Postgres, append-only)
  id, endpoint_id, cert_type ('server'|'client'),
  subject_cn, subject_o, issuer_cn, issuer_o,
  serial_number, fingerprint, valid_from, valid_to, san (jsonb),
  last_scanned, next_check_at, is_current, detected_at
```

An `EndpointConfig.id` is the join key between the two — the config defines
*what* to watch, the DB rows are the observed history of *what was found*
each time it was checked.
