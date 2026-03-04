import * as dotenv from "dotenv";
dotenv.config();

import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { Agent, fetch } from "undici";
import { setTimeout as sleep } from "node:timers/promises";
import iconv from "iconv-lite";
import * as cheerio from "cheerio";
import Database from "better-sqlite3";
import nodemailer from "nodemailer";

const BOC_URL = process.env.BOC_URL || "https://www.boc.cn/sourcedb/whpj/";
const POLL_INTERVAL = Number(process.env.POLL_INTERVAL_MS || "60000");
const SQLITE_PATH = process.env.SQLITE_PATH || "./data/quotes.sqlite";
const TIMEZONE = process.env.TIMEZONE || "Asia/Shanghai";
const ALERT_THRESHOLD = Number(process.env.ALERT_THRESHOLD || "0.05");
const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || "10000");
const FETCH_CONNECT_TIMEOUT_MS = Number(process.env.FETCH_CONNECT_TIMEOUT_MS || `${FETCH_TIMEOUT_MS}`);
const FETCH_RETRIES = Number(process.env.FETCH_RETRIES || "2");
const FETCH_RETRY_BASE_DELAY_MS = Number(process.env.FETCH_RETRY_BASE_DELAY_MS || "1000");
const ALERT_EMAIL_ENABLED = parseBoolean(process.env.ALERT_EMAIL_ENABLED, false);
const SMTP_HOST = process.env.SMTP_HOST || "";
const SMTP_PORT = Number(process.env.SMTP_PORT || "587");
const SMTP_SECURE = parseBoolean(process.env.SMTP_SECURE, false);
const SMTP_USER = process.env.SMTP_USER || "";
const SMTP_PASS = process.env.SMTP_PASS || "";
const MAIL_FROM = process.env.MAIL_FROM || "";
const MAIL_TO_RECIPIENTS = parseRecipients(process.env.MAIL_TO);
const ALERT_COOLDOWN_MINUTES = Number(process.env.ALERT_COOLDOWN_MINUTES || "30");
const DEBUG = parseBoolean(process.env.DEBUG, false);
const LEGACY_CURRENCY_NAME = process.env.CURRENCY_NAME;
const CURRENCIES = parseCurrencies(process.env.CURRENCIES, LEGACY_CURRENCY_NAME || "英镑");
const ALERT_CURRENCIES = parseAlertCurrencies(process.env.ALERT_CURRENCIES, CURRENCIES);

const QUOTE_TABLE_NAME = "fx_quotes";
const NOTIFICATION_TABLE_NAME = "fx_notifications";

const HTTP_AGENT = new Agent({
  connectTimeout: FETCH_CONNECT_TIMEOUT_MS,
  autoSelectFamily: true,
});

type Quote = {
  currencyName: string;
  spotBuy: number | null;
  cashBuy: number | null;
  spotSell: number | null;
  cashSell: number | null;
  bocConversionPrice: number | null;
  publishDate: string;
  publishTime: string;
};

type OpenRow = {
  spot_sell: number;
};

type NotificationPayload = {
  dedupeKey: string;
  currencyName: string;
  publishDate: string;
  publishTime: string;
  diff: number;
  threshold: number;
  spotSell: number;
  openSpotSell: number;
  subject: string;
  bodyText: string;
};

type NotificationRow = {
  id: number;
  dedupe_key: string;
  currency_name: string;
  publish_date: string;
  publish_time: string;
  diff: number;
  threshold: number;
  spot_sell: number;
  open_spot_sell: number;
  subject: string;
  body_text: string;
  status: "pending" | "sending" | "sent" | "failed";
  attempts: number;
  max_attempts: number;
  next_attempt_at_ms: number;
};

let mailTransporter: nodemailer.Transporter | null = null;

function parseBoolean(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined) {
    return defaultValue;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function normalizeCurrencyName(value: string): string {
  return value.replace(/\s+/g, "").trim();
}

function parseCurrencies(value: string | undefined, fallback: string): string[] {
  const source = value && value.trim() ? value : fallback;
  return source
    .split(/[，,]/)
    .map((item) => normalizeCurrencyName(item))
    .filter((item, index, arr) => item.length > 0 && arr.indexOf(item) === index);
}

function parseRecipients(value: string | undefined): string[] {
  if (!value || !value.trim()) {
    return [];
  }

  return value
    .split(/[，,;]/)
    .map((item) => item.trim())
    .filter((item, index, arr) => item.length > 0 && arr.indexOf(item) === index);
}

function parseAlertCurrencies(value: string | undefined, fallback: string[]): Set<string> {
  if (!value || !value.trim()) {
    return new Set(fallback);
  }

  const parsed = value
    .split(/[，,]/)
    .map((item) => normalizeCurrencyName(item))
    .filter((item, index, arr) => item.length > 0 && arr.indexOf(item) === index);

  return new Set(parsed);
}

function debugLog(...args: unknown[]): void {
  if (!DEBUG) {
    return;
  }

  console.log("[DEBUG]", ...args);
}

function ensureParentDir(filePath: string): void {
  const dir = path.dirname(filePath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

function canSendEmail(): boolean {
  if (!ALERT_EMAIL_ENABLED) {
    return false;
  }

  return Boolean(SMTP_HOST && SMTP_PORT > 0 && SMTP_USER && SMTP_PASS && MAIL_FROM && MAIL_TO_RECIPIENTS.length > 0);
}

function getMailer(): nodemailer.Transporter | null {
  if (!canSendEmail()) {
    return null;
  }

  if (mailTransporter) {
    return mailTransporter;
  }

  mailTransporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: SMTP_PORT,
    secure: SMTP_SECURE,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });

  return mailTransporter;
}

function formatInTimezone(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes): string => {
    return parts.find((part) => part.type === type)?.value || "00";
  };

  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

function nowInTimezone(): string {
  return formatInTimezone(new Date());
}

function parseRate(value: string): number | null {
  const normalized = value.replace(/,/g, "").trim();
  if (!normalized || normalized === "-" || normalized === "--") {
    return null;
  }

  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function roundTo3(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

function formatTo3(value: number): string {
  return roundTo3(value).toFixed(3).replace(/\.?0+$/, "");
}

function normalizeDate(value: string): string | null {
  const cleaned = value.trim().replace(/[./]/g, "-");
  const match = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) {
    return null;
  }

  const year = match[1];
  const month = match[2].padStart(2, "0");
  const day = match[3].padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeTime(value: string): string | null {
  const cleaned = value.trim();
  if (!cleaned) {
    return null;
  }

  const match = cleaned.match(/^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/);
  if (!match) {
    return null;
  }

  const hh = match[1].padStart(2, "0");
  const mm = match[2].padStart(2, "0");
  const ss = (match[3] || "0").padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

function parsePublishFields(dateCell: string, timeCell: string): { publishDate: string; publishTime: string } | null {
  const normalizedDateCell = dateCell.trim().replace(/\s+/g, " ");
  const normalizedTimeCell = timeCell.trim().replace(/\s+/g, " ");

  const datePart = normalizedDateCell.split(" ")[0] || "";
  const timePart = normalizedTimeCell || normalizedDateCell.split(" ")[1] || "";

  const publishDate = normalizeDate(datePart);
  const publishTime = normalizeTime(timePart);
  if (!publishDate || !publishTime) {
    return null;
  }

  return { publishDate, publishTime };
}

function decodeHtmlBuffer(buf: Buffer): string {
  const utf8Text = buf.toString("utf8");
  if (utf8Text.includes("货币名称") || utf8Text.includes("发布时间") || utf8Text.includes("中国银行")) {
    return utf8Text;
  }

  const gbkText = iconv.decode(buf, "gbk");
  if (gbkText.includes("货币名称") || gbkText.includes("发布时间") || gbkText.includes("中国银行")) {
    return gbkText;
  }

  return gbkText;
}

async function fetchHtml(url: string): Promise<string> {
  const attempts = Math.max(1, FETCH_RETRIES + 1);
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      debugLog("Fetch start", { url, attempt, attempts, timeoutMs: FETCH_TIMEOUT_MS, connectTimeoutMs: FETCH_CONNECT_TIMEOUT_MS });
      const res = await fetch(url, {
        headers: { "User-Agent": "boc-watcher" },
        signal: controller.signal,
        dispatcher: HTTP_AGENT,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const ab = await res.arrayBuffer();
      const buf = Buffer.from(ab);
      debugLog("Fetch success", { attempt, bytes: buf.length });
      return decodeHtmlBuffer(buf);
    } catch (error) {
      lastError = error;
      if (attempt >= attempts) {
        break;
      }

      const backoffMs = FETCH_RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
      console.warn(`Fetch attempt ${attempt}/${attempts} failed; retry in ${backoffMs}ms`, {
        error,
        connectTimeoutMs: FETCH_CONNECT_TIMEOUT_MS,
      });
      await sleep(backoffMs);
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Unknown fetch error");
}

function extractQuotes(html: string, targets: Set<string>): Quote[] {
  const $ = cheerio.load(html);
  const result: Quote[] = [];

  $("table").each((_, table) => {
    const rows = $(table).find("tr");
    rows.each((__, row) => {
      const tds = $(row).find("td");
      if (tds.length < 8) {
        return;
      }

      const currencyName = normalizeCurrencyName($(tds[0]).text().trim());
      if (!targets.has(currencyName)) {
        return;
      }

      const publish = parsePublishFields($(tds[6]).text(), $(tds[7]).text());
      if (!publish) {
        return;
      }

      result.push({
        currencyName,
        spotBuy: parseRate($(tds[1]).text()),
        cashBuy: parseRate($(tds[2]).text()),
        spotSell: parseRate($(tds[3]).text()),
        cashSell: parseRate($(tds[4]).text()),
        bocConversionPrice: parseRate($(tds[5]).text()),
        publishDate: publish.publishDate,
        publishTime: publish.publishTime,
      });
    });
  });

  const deduped = new Map<string, Quote>();
  for (const quote of result) {
    deduped.set(`${quote.currencyName}|${quote.publishDate}|${quote.publishTime}`, quote);
  }

  return [...deduped.values()];
}

function tableExists(db: Database.Database, tableName: string): boolean {
  const row = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`).get(tableName) as { name: string } | undefined;
  return Boolean(row?.name);
}

function createQuoteTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS "${QUOTE_TABLE_NAME}"(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      currency_name TEXT NOT NULL,
      spot_buy REAL,
      cash_buy REAL,
      spot_sell REAL,
      cash_sell REAL,
      boc_conversion_price REAL,
      publish_date TEXT NOT NULL,
      publish_time TEXT NOT NULL,
      fetched_at TEXT NOT NULL,
      UNIQUE(currency_name, publish_date, publish_time)
    );
  `);
}

function createNotificationTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS "${NOTIFICATION_TABLE_NAME}"(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dedupe_key TEXT NOT NULL UNIQUE,
      currency_name TEXT NOT NULL,
      publish_date TEXT NOT NULL,
      publish_time TEXT NOT NULL,
      diff REAL NOT NULL,
      threshold REAL NOT NULL,
      spot_sell REAL NOT NULL,
      open_spot_sell REAL NOT NULL,
      subject TEXT NOT NULL,
      body_text TEXT NOT NULL,
      status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      next_attempt_at_ms INTEGER NOT NULL,
      last_error TEXT,
      locked_at_ms INTEGER,
      sent_at_ms INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notifications_status_next ON "${NOTIFICATION_TABLE_NAME}"(status, next_attempt_at_ms);`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notifications_sent_currency ON "${NOTIFICATION_TABLE_NAME}"(currency_name, sent_at_ms);`);
  db.exec(`UPDATE "${NOTIFICATION_TABLE_NAME}" SET diff = ROUND(diff, 3) WHERE diff IS NOT NULL;`);
}

function migrateLegacyQuotes(db: Database.Database, legacyTableName: string): void {
  if (!tableExists(db, legacyTableName)) {
    return;
  }

  const columns = db.prepare(`PRAGMA table_info("${legacyTableName}")`).all() as Array<{ name: string }>;
  const hasModernColumns = columns.some((c) => c.name === "currency_name")
    && columns.some((c) => c.name === "publish_date")
    && columns.some((c) => c.name === "publish_time");

  if (hasModernColumns) {
    db.exec(`
      INSERT OR IGNORE INTO "${QUOTE_TABLE_NAME}"(
        currency_name, spot_buy, cash_buy, spot_sell, cash_sell, boc_conversion_price, publish_date, publish_time, fetched_at
      )
      SELECT
        currency_name, spot_buy, cash_buy, spot_sell, cash_sell, boc_conversion_price, publish_date, publish_time, fetched_at
      FROM "${legacyTableName}";
    `);
  } else {
    db.prepare(`
      INSERT OR IGNORE INTO "${QUOTE_TABLE_NAME}"(
        currency_name, spot_sell, publish_date, publish_time, fetched_at
      )
      SELECT
        COALESCE(currency, ?) AS currency_name,
        spot_sell,
        COALESCE(quote_date, ''),
        COALESCE(publish_time, ''),
        COALESCE(fetched_at, ?)
      FROM "${legacyTableName}";
    `).run(CURRENCIES[0] || "英镑", nowInTimezone());
  }

  db.exec(`DROP TABLE "${legacyTableName}";`);
}

function initDb(db: Database.Database): void {
  createQuoteTable(db);
  createNotificationTable(db);

  migrateLegacyQuotes(db, "gbp-cny");
  migrateLegacyQuotes(db, "gbp-cny_old");
  if (tableExists(db, `${QUOTE_TABLE_NAME}_legacy`)) {
    migrateLegacyQuotes(db, `${QUOTE_TABLE_NAME}_legacy`);
  }
}

function buildNotificationPayload(quote: Quote, diff: number, openSpotSell: number): NotificationPayload {
  const thresholdKey = ALERT_THRESHOLD.toFixed(6);
  const dedupeKey = `${quote.currencyName}|${quote.publishDate}|${quote.publishTime}|threshold:${thresholdKey}`;
  const subject = `[BOC Watcher] ${quote.currencyName} alert ${quote.spotSell}`;
  const bodyText = [
    "FX threshold alert",
    `publishDate: ${quote.publishDate}`,
    `publishTime: ${quote.publishTime}`,
    `currency: ${quote.currencyName}`,
    `spotSell: ${quote.spotSell}`,
    `openSpotSell: ${openSpotSell}`,
    `diff: ${formatTo3(diff)}`,
    `threshold: ${ALERT_THRESHOLD}`,
    `fetchedAt: ${nowInTimezone()}`,
  ].join("\n");

  return {
    dedupeKey,
    currencyName: quote.currencyName,
    publishDate: quote.publishDate,
    publishTime: quote.publishTime,
    diff,
    threshold: ALERT_THRESHOLD,
    spotSell: quote.spotSell as number,
    openSpotSell,
    subject,
    bodyText,
  };
}

function shouldEnqueueByCooldown(db: Database.Database, currencyName: string, nowMs: number): boolean {
  const cooldownMs = ALERT_COOLDOWN_MINUTES * 60 * 1000;
  if (cooldownMs <= 0) {
    return true;
  }

  const row = db.prepare(`
    SELECT sent_at_ms FROM "${NOTIFICATION_TABLE_NAME}"
    WHERE currency_name=? AND status='sent' AND sent_at_ms IS NOT NULL
    ORDER BY sent_at_ms DESC LIMIT 1
  `).get(currencyName) as { sent_at_ms: number } | undefined;

  if (!row) {
    return true;
  }

  return nowMs - row.sent_at_ms >= cooldownMs;
}

async function processNotificationQueue(db: Database.Database): Promise<void> {
  const nowMs = Date.now();
  const pending = db.prepare(`
    SELECT * FROM "${NOTIFICATION_TABLE_NAME}"
    WHERE status='pending' AND next_attempt_at_ms<=? AND attempts<max_attempts
    ORDER BY id ASC
    LIMIT 10
  `).all(nowMs) as NotificationRow[];

  if (pending.length === 0) {
    return;
  }

  if (!canSendEmail()) {
    debugLog("Notification queue has pending rows but email is disabled/misconfigured", { count: pending.length });
    return;
  }

  const transporter = getMailer();
  if (!transporter) {
    return;
  }

  const claimStmt = db.prepare(`
    UPDATE "${NOTIFICATION_TABLE_NAME}"
    SET status='sending', attempts=attempts+1, locked_at_ms=?, updated_at=?
    WHERE id=? AND status='pending' AND next_attempt_at_ms<=? AND attempts<max_attempts
  `);

  const markSentStmt = db.prepare(`
    UPDATE "${NOTIFICATION_TABLE_NAME}"
    SET status='sent', sent_at_ms=?, updated_at=?, last_error=NULL
    WHERE id=?
  `);

  const markFailedStmt = db.prepare(`
    UPDATE "${NOTIFICATION_TABLE_NAME}"
    SET status='pending', next_attempt_at_ms=?, last_error=?, updated_at=?
    WHERE id=?
  `);

  for (const row of pending) {
    const claimed = claimStmt.run(nowMs, nowInTimezone(), row.id, nowMs);
    if (claimed.changes === 0) {
      continue;
    }

    try {
      await transporter.sendMail({
        from: MAIL_FROM,
        to: MAIL_TO_RECIPIENTS,
        subject: row.subject,
        text: row.body_text,
      });
      markSentStmt.run(Date.now(), nowInTimezone(), row.id);
      debugLog("Notification sent", { id: row.id, dedupeKey: row.dedupe_key });
    } catch (error) {
      const attempts = row.attempts + 1;
      const backoffMs = Math.min(15 * 60 * 1000, Math.pow(2, attempts) * 1000);
      const nextAttemptMs = Date.now() + backoffMs;
      markFailedStmt.run(nextAttemptMs, String(error), nowInTimezone(), row.id);
      console.error("Failed to send queued notification", { id: row.id, error });
    }
  }
}

function logEmailConfigWarnings(): void {
  if (!ALERT_EMAIL_ENABLED) {
    return;
  }

  if (!canSendEmail()) {
    console.warn("ALERT email enabled but SMTP/MAIL settings are incomplete. Notifications will remain pending.");
  }
}

function createPoller(db: Database.Database) {
  const insertQuoteStmt = db.prepare(`
    INSERT INTO "${QUOTE_TABLE_NAME}"(
      currency_name, spot_buy, cash_buy, spot_sell, cash_sell, boc_conversion_price, publish_date, publish_time, fetched_at
    )
    VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(currency_name, publish_date, publish_time) DO UPDATE SET
      spot_buy=excluded.spot_buy,
      cash_buy=excluded.cash_buy,
      spot_sell=excluded.spot_sell,
      cash_sell=excluded.cash_sell,
      boc_conversion_price=excluded.boc_conversion_price,
      fetched_at=excluded.fetched_at
  `);

  const openStmt = db.prepare<[string, string], OpenRow>(`
    SELECT spot_sell FROM "${QUOTE_TABLE_NAME}"
    WHERE currency_name=? AND publish_date=? AND spot_sell IS NOT NULL AND publish_time<>''
    ORDER BY publish_time ASC LIMIT 1
  `);

  const enqueueStmt = db.prepare(`
    INSERT OR IGNORE INTO "${NOTIFICATION_TABLE_NAME}"(
      dedupe_key, currency_name, publish_date, publish_time, diff, threshold, spot_sell, open_spot_sell,
      subject, body_text, status, attempts, max_attempts, next_attempt_at_ms, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, 5, ?, ?, ?)
  `);

  const targets = new Set(CURRENCIES);

  return async () => {
    const startedAt = Date.now();
    debugLog("Poll tick start", { targets: CURRENCIES });

    try {
      const html = await fetchHtml(BOC_URL);
      const quotes = extractQuotes(html, targets);

      if (quotes.length === 0) {
        console.warn("No configured currencies found in current page", { currencies: CURRENCIES });
      }

      for (const quote of quotes) {
        insertQuoteStmt.run(
          quote.currencyName,
          quote.spotBuy,
          quote.cashBuy,
          quote.spotSell,
          quote.cashSell,
          quote.bocConversionPrice,
          quote.publishDate,
          quote.publishTime,
          nowInTimezone(),
        );

        const open = openStmt.get(quote.currencyName, quote.publishDate);
        if (open && quote.spotSell !== null) {
          if (!ALERT_CURRENCIES.has(quote.currencyName)) {
            debugLog("Alert currency filtered out", quote.currencyName);
            continue;
          }

          const rawDiff = Math.abs(quote.spotSell - open.spot_sell);
          const diff = roundTo3(rawDiff);
          if (rawDiff > ALERT_THRESHOLD) {
            const nowMs = Date.now();
            if (shouldEnqueueByCooldown(db, quote.currencyName, nowMs)) {
              const payload = buildNotificationPayload(quote, diff, open.spot_sell);
              enqueueStmt.run(
                payload.dedupeKey,
                payload.currencyName,
                payload.publishDate,
                payload.publishTime,
                payload.diff,
                payload.threshold,
                payload.spotSell,
                payload.openSpotSell,
                payload.subject,
                payload.bodyText,
                nowMs,
                nowInTimezone(),
                nowInTimezone(),
              );
              console.log("ALERT-QUEUED", quote.currencyName, formatTo3(diff), quote.spotSell, open.spot_sell);
            } else {
              debugLog("Alert suppressed by cooldown", quote.currencyName);
            }
          }
        }

        console.log("OK", quote.currencyName, quote.publishDate, quote.publishTime, quote.spotSell);
      }
    } finally {
      await processNotificationQueue(db);
      debugLog("Poll tick done", { durationMs: Date.now() - startedAt });
    }
  };
}

export function startWatcher(): { stop: () => void } {
  ensureParentDir(SQLITE_PATH);
  const db = new Database(SQLITE_PATH);
  initDb(db);
  logEmailConfigWarnings();

  debugLog("Watcher config", {
    BOC_URL,
    POLL_INTERVAL,
    SQLITE_PATH,
    TIMEZONE,
    ALERT_THRESHOLD,
    FETCH_TIMEOUT_MS,
    FETCH_CONNECT_TIMEOUT_MS,
    FETCH_RETRIES,
    FETCH_RETRY_BASE_DELAY_MS,
    CURRENCIES,
    ALERT_CURRENCIES: [...ALERT_CURRENCIES],
    MAIL_TO_RECIPIENTS,
    DEBUG,
  });

  let polling = false;
  const pollOnce = createPoller(db);

  const runTick = async () => {
    if (polling) {
      console.warn("Previous poll still running, skip this tick");
      return;
    }

    polling = true;
    try {
      await pollOnce();
    } catch (e) {
      console.error("Poll tick failed", {
        error: e,
        url: BOC_URL,
        timeoutMs: FETCH_TIMEOUT_MS,
        connectTimeoutMs: FETCH_CONNECT_TIMEOUT_MS,
        retries: FETCH_RETRIES,
      });
    } finally {
      polling = false;
    }
  };

  void runTick();
  const timer = setInterval(() => {
    void runTick();
  }, POLL_INTERVAL);

  const stop = () => {
    clearInterval(timer);
    db.close();
  };

  return { stop };
}

function setupSignalHandlers(stop: () => void): void {
  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down...`);
    try {
      stop();
    } finally {
      process.exit(0);
    }
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

export function runForeground(): void {
  const app = startWatcher();
  setupSignalHandlers(app.stop);
}

function main(): void {
  runForeground();
}

if (require.main === module) {
  main();
}
