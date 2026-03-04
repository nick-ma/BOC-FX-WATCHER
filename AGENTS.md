# AGENTS.md

Guidance for coding agents in `boc-gbp-cny-watcher`.

## Project summary

- Node.js + TypeScript polling service.
- Fetches BOC FX page, extracts configured currency quote data, writes to SQLite.
- Main implementation is currently `src/index.ts`.

## Canonical files

- `package.json`
- `tsconfig.json`
- `src/index.ts`
- `.env.example`
- `README.md`

## Toolchain and runtime

- Package manager: `npm` (`package-lock.json` present)
- TS compiler: `tsc`
- Module/output model: CommonJS
- Source entrypoint: `src/index.ts`
- Built entrypoint: `dist/index.js`

## Commands

### Install + configure

```bash
npm install
cp .env.example .env
```

### Development

```bash
npm run dev
```

### Build + start

```bash
npm run build
npm start
```

## Build / lint / test reference

### Available scripts

- `npm run dev` → `node -r dotenv/config node_modules/ts-node/register src/index.ts`
- `npm run build` → `tsc`
- `npm start` → `node dist/index.js`

### Lint status

- No lint script in root `package.json`.
- No root ESLint/Prettier/Biome config detected.

### Test status

- No test script in root `package.json`.
- No repository tests found outside `node_modules`.

### Single-test command

- **N/A currently** (tests are not configured).
- If tests are added, document exact single-test syntax here.

## Code style guidelines (observed)

Follow existing patterns unless explicitly asked to standardize differently.

### Imports / modules

- Use TS `import` syntax.
- Mixed import forms are already used:
  - namespace (`import * as dotenv from "dotenv"`)
  - default (`import iconv from "iconv-lite"`)
  - named (`import { fetch } from "undici"`)
- Initialize dotenv before reading env vars.

### Formatting

- Prefer double quotes.
- Keep semicolons.
- Keep SQL readable in multiline template literals.
- No formatter is enforced; keep local consistency in touched code.

### Naming

- Top-level config constants: `UPPER_SNAKE_CASE`.
- Functions/locals: `camelCase`.
- Prefer domain-specific names (`publishTime`, `spotSell`, etc.).

### Types

- TS `strict` mode is enabled.
- Prefer explicit parameter/return types on new/changed functions.
- Avoid adding new `any` usage.

### Error handling

- Wrap network/polling work in `try/catch`.
- Preserve decode fallback (`gbk` decode, fallback to `utf8`).
- Log actionable context; do not silently swallow errors.

### Data / DB

- SQLite quote table is `"fx_quotes"`.
- Persist quote fields: id, currency_name, spot_buy, cash_buy, spot_sell, cash_sell, boc_conversion_price, publish_date, publish_time, fetched_at.
- Quote upsert conflict key is `(currency_name, publish_date, publish_time)`.
- Notification table is `"fx_notifications"`.
- Notification flow: enqueue threshold events into `fx_notifications`, then send email by consuming pending rows and updating send status.
- `fetched_at` should be recorded in China timezone string format.

## Environment variable contract

Keys from `.env.example`:

- `BOC_URL`, `POLL_INTERVAL_MS`, `CURRENCIES`, `ALERT_CURRENCIES`, `DEBUG`, `SQLITE_PATH`
- `ALERT_THRESHOLD`, `TIMEZONE`, `ALERT_EMAIL_ENABLED`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`
- `MAIL_FROM`, `MAIL_TO` (supports multiple recipients), `ALERT_COOLDOWN_MINUTES`

Guidance:

- Parse numeric envs explicitly (`Number(...)`).
- Keep sensible non-secret defaults.
- Never commit credentials in `.env`.

## External libraries (evidence-based)

- `undici` for HTTP fetch.
- `iconv-lite` for GBK decoding.
- `cheerio` for HTML parsing.
- `better-sqlite3` for synchronous SQLite operations.
- `nodemailer` is used for SMTP alert email delivery.

## Agent change policy

- Keep changes surgical in this small codebase.
- Preserve polling-service behavior unless asked otherwise.
- If adding lint/test/formatter tooling, update `README.md` and this file.
- If adding tests, define `npm test` and single-test syntax here.

## Validation checklist (current reality)

Available verification command:

```bash
npm run build
```

Optional runtime check:

```bash
npm run dev
```

Current limitations:

- No lint command exists.
- No test command exists.

## Cursor / Copilot rules

Checked:

- `.cursor/rules/`
- `.cursorrules`
- `.github/copilot-instructions.md`

Status: none of these files/directories exist in this repository.

If added later, merge their constraints into this AGENTS.md.
