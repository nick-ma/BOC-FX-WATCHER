# BOC FX Watcher

A small Node.js (TypeScript) service that periodically fetches the Bank of China FX page and stores configured currencies into a SQLite database.

Features:

- Polls BOC FX page (default: every 60 seconds)
- Extracts the full BOC row fields (货币名称/现汇买入价/现钞买入价/现汇卖出价/现钞卖出价/中行折算价/发布日期/发布时间)
- Stores all extracted fields into SQLite
- Uses **货币名称 + 发布日期 + 发布时间** as UPSERT key
- Computes difference vs the day's opening price
- Sends email alert (with cooldown) when threshold is exceeded
- Uses DB-backed notification queue (emails are sent by consuming notification rows)
- Supports rule-based alerts: today / 3d / 7d / 30d window breakout + fixed upper/lower band
- Exposes read-only `GET /api/quotes` for paginated historical data queries

## Install

```bash
npm install
```

## Configure

Copy env file:

```bash
cp .env.example .env
```

Edit currencies / SMTP / threshold etc.

Rule-based alert options:

- `ALERT_RULE_TODAY_ENABLED`, `ALERT_RULE_TODAY_DELTA_MIN`
- `ALERT_RULE_TODAY_MIN_SAMPLES` (default `10`; Today rule starts when same-day historical samples are `> ALERT_RULE_TODAY_MIN_SAMPLES`)
- `ALERT_RULE_3D_ENABLED`, `ALERT_RULE_3D_DELTA_MIN`
- `ALERT_RULE_7D_ENABLED`, `ALERT_RULE_7D_DELTA_MIN`
- `ALERT_RULE_30D_ENABLED`, `ALERT_RULE_30D_DELTA_MIN`
- `ALERT_RULE_FIXED_BAND_ENABLED`, `ALERT_RULE_FIXED_LOWER_LIMIT`, `ALERT_RULE_FIXED_UPPER_LIMIT`

API options:

- `API_ENABLED` (default `true`)
- `API_HOST` (default `0.0.0.0`)
- `API_PORT` (default `8787`)

bknd sidecar options (R-002):

- `BKND_ENABLED` (default `false`; when `true`, watcher starts bknd as sidecar)
- `BKND_HOST` (default `127.0.0.1`)
- `BKND_PORT` (default `1337`)
- `BKND_MODE` (`code` or `db`, default `code`)
- `BKND_DB_URL` (default points to the same SQLite file as watcher)

Network resilience options:

- `FETCH_TIMEOUT_MS` (default `10000`)
- `FETCH_CONNECT_TIMEOUT_MS` (default follows `FETCH_TIMEOUT_MS`, controls TCP connect timeout)
- `FETCH_RETRIES` (default `2`, total attempts = retries + 1)
- `FETCH_RETRY_BASE_DELAY_MS` (default `1000`, exponential backoff)

Collection and debug options:

- `CURRENCIES` (comma-separated, e.g. `英镑,美元,欧元`)
- `ALERT_CURRENCIES` (comma-separated; controls which currencies can trigger/send alerts; defaults to `CURRENCIES`)
- `DEBUG` (`true` or `false`)

Email recipients:

- `MAIL_TO` supports multiple recipients separated by comma/semicolon.

Exchange service time window (email sending guard):

- `BOC_EXCHANGE_SERVICE_START` (default `07:00`)
- `BOC_EXCHANGE_SERVICE_END` (default `23:00`)
- Notification emails are sent only within this time window (based on `TIMEZONE`).
- Outside the window, notification rows stay pending and will be retried in later ticks.

## Run (dev)

```bash
npm run dev
```

Run bknd sidecar only:

```bash
npm run bknd:dev
```

Direct CLI usage (without npm scripts):

```bash
npx bknd run --server node --config bknd.config.cjs --port 1337 --no-open
```

`bknd.config.cjs` explicitly loads `.env` via `dotenv`, so env values (e.g. `BKND_DB_URL`, `BKND_MODE`) are available even when starting with plain `npx bknd run`.

If bknd Admin UI opens but shows no entities/data, this usually means the data schema was not applied yet.
Use the following first-time bootstrap flow:

```bash
# 1) Ensure BKND_DB_URL points to your sqlite file in .env
#    e.g. BKND_DB_URL=file:./data/quotes.sqlite

# 2) Sync schema from bknd.config.cjs (code mode)
npm run bknd:sync

# 3) Start bknd and open admin UI again
npm run bknd:dev
```

Notes:

- In `BKND_MODE=code`, schema comes from `bknd.config.cjs` and should be synced with `bknd sync --force`.
- In `BKND_MODE=db` (UI-only), initial config behavior differs and may depend on database bootstrap state.

Useful bknd CLI helpers:

```bash
npm run bknd:config
npm run bknd:types
npm run bknd:sync
```

Note:

- `bknd.config.ts` enables SQLite WAL mode (`PRAGMA journal_mode = WAL`) for better coexistence with watcher reads/writes.
- `bknd` is currently in beta according to official docs; keep version pinned and validate in staging first.

## Build

```bash
npm run build
npm start
```

## Service CLI (start/stop/restart/status/logs/foreground)

After build, use:

```bash
npm run service -- start
npm run service -- status
npm run service -- logs
npm run service -- logs -f
npm run service -- notifications
npm run service -- notifications 50
npm run service -- resend 123
npm run service -- clear-notifications
npm run service -- restart
npm run service -- stop
```

Run in foreground via CLI:

```bash
npm run service -- run
```

Development CLI (ts-node):

```bash
npm run service:dev -- status
```

## Quotes Query API

Endpoint:

- `GET /api/quotes`

Query params:

- `page` (default `1`, min `1`)
- `pageSize` (default `20`, range `1~200`)
- `currencyName` (exact match)
- `startDate`, `endDate` (format `YYYY-MM-DD`)
- `startTime`, `endTime` (format `HH:mm` or `HH:mm:ss`)

Examples:

```bash
curl "http://127.0.0.1:8787/api/quotes?page=1&pageSize=20&currencyName=英镑"
curl "http://127.0.0.1:8787/api/quotes?startDate=2026-03-01&endDate=2026-03-04"
curl "http://127.0.0.1:8787/api/quotes?startTime=09:00:00&endTime=12:00:00"
```

Response shape:

```json
{
  "page": 1,
  "pageSize": 20,
  "total": 123,
  "items": []
}
```

## Database

SQLite table:

```
"fx_quotes"
```

Columns:

- id (INTEGER PRIMARY KEY AUTOINCREMENT)
- currency_name (NOT NULL)
- spot_buy
- cash_buy
- spot_sell
- cash_sell
- boc_conversion_price
- publish_date (NOT NULL)
- publish_time (NOT NULL)
- fetched_at (NOT NULL, China timezone)

Unique key:

- (currency_name, publish_date, publish_time)

Notification queue table:

```
"fx_notifications"
```

(`src/db.ts` exports `QUOTE_TABLE_NAME` / `NOTIFICATION_TABLE_NAME` as schema constants.)

Important columns:

- id (INTEGER PRIMARY KEY AUTOINCREMENT)
- dedupe_key (UNIQUE)
- currency_name, publish_date, publish_time
- diff, threshold, spot_sell, open_spot_sell
- status (`pending` / `sending` / `sent`)
- attempts, max_attempts, next_attempt_at_ms
- sent_at_ms, last_error

Notes:

- Threshold events are first inserted into `fx_notifications`.
- Email sender consumes pending rows and updates status.
- This makes notification sending state persistent across process restarts.

## Deploy

You can run this with:

- systemd
- docker
- pm2
- any Node.js host

The process is long-running and polls on a fixed interval.

## Code Structure (Modular)

Core runtime is now split by feature responsibility:

- `src/index.ts`: thin entrypoint, exports `startWatcher` / `runForeground`
- `src/watcher.ts`: service lifecycle (bootstrap DB, timer loop, signal shutdown)
- `src/poller.ts`: one poll tick orchestration (fetch -> parse -> persist -> alert enqueue -> queue consume)

Domain modules:

- `src/config.ts`: env loading (`dotenv.config()`) and all runtime config constants
- `src/fetcher.ts`: resilient HTTP fetch + retry + timeout + GBK/UTF-8 decode
- `src/parser.ts`: extract target currencies from BOC HTML table
- `src/db.ts`: SQLite schema creation and legacy table migration
- `src/notifications.ts`: alert payload build, cooldown check, queue sending via SMTP

Shared helpers:

- `src/types.ts`: core TypeScript types
- `src/utils.ts`: parsing/formatting helpers (rate/date/time/rounding)
- `src/time.ts`: timezone-aware timestamp formatting
- `src/logging.ts`: debug logging gate
- `src/storage.ts`: filesystem helper for DB parent directory

Behavioral invariants kept after refactor:

- Same DB table names and quote UPSERT key
- Same alert dedupe + cooldown semantics
- Same pending notification retry/backoff behavior
- Notification queue is still processed in poll `finally` block
