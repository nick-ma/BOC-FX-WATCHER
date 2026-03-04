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

## Run (dev)

```bash
npm run dev
```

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
