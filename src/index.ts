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
const MAIL_TO = process.env.MAIL_TO || "";
const ALERT_COOLDOWN_MINUTES = Number(process.env.ALERT_COOLDOWN_MINUTES || "30");
const DEBUG = parseBoolean(process.env.DEBUG, false);
const LEGACY_CURRENCY_NAME = process.env.CURRENCY_NAME;
const CURRENCIES = parseCurrencies(process.env.CURRENCIES, LEGACY_CURRENCY_NAME || "英镑");
const TABLE_NAME = "fx_quotes";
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

type AlertContext = {
  diff: number;
  threshold: number;
  quote: Quote;
  openSpotSell: number;
};

let mailTransporter: nodemailer.Transporter | null = null;
const lastAlertSentAtByCurrency = new Map<string, number>();

function parseBoolean(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined) {
    return defaultValue;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function parseCurrencies(value: string | undefined, fallback: string): string[] {
  const source = value && value.trim() ? value : fallback;
  return source
    .split(/[，,]/)
    .map((item) => normalizeCurrencyName(item))
    .filter((item, index, arr) => item.length > 0 && arr.indexOf(item) === index);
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

  return Boolean(SMTP_HOST && SMTP_PORT > 0 && SMTP_USER && SMTP_PASS && MAIL_FROM && MAIL_TO);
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

function nowInTimezone(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date());

  const get = (type: Intl.DateTimeFormatPartTypes): string => {
    return parts.find((part) => part.type === type)?.value || "00";
  };

  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

function parseRate(value: string): number | null {
  const normalized = value.replace(/,/g, "").trim();
  if (!normalized || normalized === "-" || normalized === "--") {
    return null;
  }

  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function parsePublishFields(dateCell: string, timeCell: string): { publishDate: string; publishTime: string } {
  const normalizedDateCell = dateCell.trim().replace(/[./]/g, "-").replace(/\s+/g, " ");
  const normalizedTimeCell = timeCell.trim().replace(/\s+/g, " ");

  const parts = normalizedDateCell.split(" ");
  const publishDate = parts[0] || normalizedDateCell;
  const publishTime = normalizedTimeCell || parts[1] || "";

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
      debugLog("Fetch start", { url, attempt, attempts, timeoutMs: FETCH_TIMEOUT_MS });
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

function normalizeCurrencyName(value: string): string {
  return value.replace(/\s+/g, "").trim();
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

      const currencyNameRaw = $(tds[0]).text().trim();
      const currencyName = normalizeCurrencyName(currencyNameRaw);
      if (!targets.has(currencyName)) {
        return;
      }

      const publish = parsePublishFields($(tds[6]).text(), $(tds[7]).text());

      const quote: Quote = {
        currencyName,
        spotBuy: parseRate($(tds[1]).text()),
        cashBuy: parseRate($(tds[2]).text()),
        spotSell: parseRate($(tds[3]).text()),
        cashSell: parseRate($(tds[4]).text()),
        bocConversionPrice: parseRate($(tds[5]).text()),
        publishDate: publish.publishDate,
        publishTime: publish.publishTime,
      };

      result.push(quote);
    });
  });

  const deduped = new Map<string, Quote>();
  for (const quote of result) {
    deduped.set(`${quote.currencyName}|${quote.publishDate}|${quote.publishTime}`, quote);
  }

  return [...deduped.values()];
}

function tableExists(db: Database.Database, tableName: string): boolean {
  const row = db.prepare(`
    SELECT name FROM sqlite_master WHERE type='table' AND name=?
  `).get(tableName) as { name: string } | undefined;
  return Boolean(row?.name);
}

function createQuoteTable(db: Database.Database): void {
  db.exec(`
  CREATE TABLE IF NOT EXISTS "${TABLE_NAME}"(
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

function hasTargetSchema(db: Database.Database): boolean {
  if (!tableExists(db, TABLE_NAME)) {
    return false;
  }

  const columns = db.prepare(`PRAGMA table_info("${TABLE_NAME}")`).all() as Array<{ name: string }>;
  return columns.some((column) => column.name === "id")
    && columns.some((column) => column.name === "currency_name")
    && columns.some((column) => column.name === "publish_date")
    && columns.some((column) => column.name === "publish_time");
}

function migrateFromLegacyTable(db: Database.Database, legacyTableName: string): void {
  if (!tableExists(db, legacyTableName)) {
    return;
  }

  const columns = db.prepare(`PRAGMA table_info("${legacyTableName}")`).all() as Array<{ name: string }>;
  const hasNewColumns = columns.some((column) => column.name === "currency_name")
    && columns.some((column) => column.name === "publish_date")
    && columns.some((column) => column.name === "publish_time");

  if (hasNewColumns) {
    db.exec(`
      INSERT OR IGNORE INTO "${TABLE_NAME}"(
        currency_name,
        spot_buy,
        cash_buy,
        spot_sell,
        cash_sell,
        boc_conversion_price,
        publish_date,
        publish_time,
        fetched_at
      )
      SELECT
        currency_name,
        spot_buy,
        cash_buy,
        spot_sell,
        cash_sell,
        boc_conversion_price,
        publish_date,
        publish_time,
        fetched_at
      FROM "${legacyTableName}"
    `);
  } else {
    db.prepare(`
      INSERT OR IGNORE INTO "${TABLE_NAME}"(
        currency_name,
        spot_sell,
        publish_date,
        publish_time,
        fetched_at
      )
      SELECT
        COALESCE(currency, ?) AS currency_name,
        spot_sell,
        COALESCE(quote_date, '') AS publish_date,
        COALESCE(publish_time, '') AS publish_time,
        COALESCE(fetched_at, ?) AS fetched_at
      FROM "${legacyTableName}"
    `).run(CURRENCIES[0] || "英镑", nowInTimezone());
  }

  db.exec(`DROP TABLE "${legacyTableName}";`);
}

function initDb(db: Database.Database): void {
  if (!hasTargetSchema(db)) {
    if (tableExists(db, TABLE_NAME)) {
      db.exec(`ALTER TABLE "${TABLE_NAME}" RENAME TO "${TABLE_NAME}_legacy";`);
    }
    createQuoteTable(db);
    migrateFromLegacyTable(db, `${TABLE_NAME}_legacy`);
  }

  migrateFromLegacyTable(db, "gbp-cny");
  if (tableExists(db, "gbp-cny_old")) {
    migrateFromLegacyTable(db, "gbp-cny_old");
  }
}

function shouldSendAlertEmail(currencyName: string, nowMs: number): boolean {
  const cooldownMs = ALERT_COOLDOWN_MINUTES * 60 * 1000;
  if (cooldownMs <= 0) {
    return true;
  }

  const last = lastAlertSentAtByCurrency.get(currencyName) || 0;
  return nowMs - last >= cooldownMs;
}

async function sendAlertEmail(context: AlertContext): Promise<void> {
  const transporter = getMailer();
  if (!transporter) {
    return;
  }

  const nowMs = Date.now();
  if (!shouldSendAlertEmail(context.quote.currencyName, nowMs)) {
    debugLog("Alert suppressed by cooldown", context.quote.currencyName);
    return;
  }

  const subject = `[BOC Watcher] ${context.quote.currencyName} alert ${context.quote.spotSell}`;
  const text = [
    "FX threshold alert",
    `publishDate: ${context.quote.publishDate}`,
    `publishTime: ${context.quote.publishTime}`,
    `currency: ${context.quote.currencyName}`,
    `spotSell: ${context.quote.spotSell}`,
    `openSpotSell: ${context.openSpotSell}`,
    `diff: ${context.diff}`,
    `threshold: ${context.threshold}`,
    `fetchedAt: ${nowInTimezone()}`,
  ].join("\n");

  await transporter.sendMail({
    from: MAIL_FROM,
    to: MAIL_TO,
    subject,
    text,
  });

  lastAlertSentAtByCurrency.set(context.quote.currencyName, nowMs);
}

function logEmailConfigWarnings(): void {
  if (!ALERT_EMAIL_ENABLED) {
    return;
  }

  if (!canSendEmail()) {
    console.warn("ALERT email enabled but SMTP/MAIL settings are incomplete. Email alerts will be skipped.");
  }
}

function createPoller(db: Database.Database) {
  const insertStmt = db.prepare(`
    INSERT INTO "${TABLE_NAME}"(
      currency_name,
      spot_buy,
      cash_buy,
      spot_sell,
      cash_sell,
      boc_conversion_price,
      publish_date,
      publish_time,
      fetched_at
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
    SELECT spot_sell FROM "${TABLE_NAME}"
    WHERE currency_name=? AND publish_date=? AND spot_sell IS NOT NULL
    ORDER BY publish_time ASC LIMIT 1
  `);

  const targets = new Set(CURRENCIES);

  return async () => {
    const startedAt = Date.now();
    debugLog("Poll tick start", { targets: CURRENCIES });

    const html = await fetchHtml(BOC_URL);
    const quotes = extractQuotes(html, targets);

    if (quotes.length === 0) {
      if (DEBUG) {
        const allCurrencies = new Set<string>();
        const $ = cheerio.load(html);
        $("table tr").each((_, row) => {
          const first = $(row).find("td").first();
          if (!first.length) {
            return;
          }
          const text = normalizeCurrencyName(first.text());
          if (text) {
            allCurrencies.add(text);
          }
        });

        debugLog("No target currencies matched", {
          targets: [...targets],
          sampleCurrencies: [...allCurrencies].slice(0, 20),
        });
      }
      console.warn("No configured currencies found in current page", { currencies: CURRENCIES });
      return;
    }

    for (const quote of quotes) {
      insertStmt.run(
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
        const diff = Math.abs(quote.spotSell - open.spot_sell);
        if (diff > ALERT_THRESHOLD) {
          console.log("ALERT", quote.currencyName, diff, quote.spotSell, open.spot_sell);
          try {
            await sendAlertEmail({
              diff,
              threshold: ALERT_THRESHOLD,
              quote,
              openSpotSell: open.spot_sell,
            });
          } catch (error) {
            console.error("Failed to send alert email", error);
          }
        }
      }

      console.log("OK", quote.currencyName, quote.publishDate, quote.publishTime, quote.spotSell);
    }

    debugLog("Poll tick done", { durationMs: Date.now() - startedAt, rows: quotes.length });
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
