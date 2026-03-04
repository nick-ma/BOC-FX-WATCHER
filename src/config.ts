import * as dotenv from "dotenv";

dotenv.config();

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

export const BOC_URL = process.env.BOC_URL || "https://www.boc.cn/sourcedb/whpj/";
export const POLL_INTERVAL = Number(process.env.POLL_INTERVAL_MS || "60000");
export const SQLITE_PATH = process.env.SQLITE_PATH || "./data/quotes.sqlite";
export const TIMEZONE = process.env.TIMEZONE || "Asia/Shanghai";
export const ALERT_THRESHOLD = Number(process.env.ALERT_THRESHOLD || "0.05");
export const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || "10000");
export const FETCH_CONNECT_TIMEOUT_MS = Number(process.env.FETCH_CONNECT_TIMEOUT_MS || `${FETCH_TIMEOUT_MS}`);
export const FETCH_RETRIES = Number(process.env.FETCH_RETRIES || "2");
export const FETCH_RETRY_BASE_DELAY_MS = Number(process.env.FETCH_RETRY_BASE_DELAY_MS || "1000");
export const ALERT_EMAIL_ENABLED = parseBoolean(process.env.ALERT_EMAIL_ENABLED, false);
export const SMTP_HOST = process.env.SMTP_HOST || "";
export const SMTP_PORT = Number(process.env.SMTP_PORT || "587");
export const SMTP_SECURE = parseBoolean(process.env.SMTP_SECURE, false);
export const SMTP_USER = process.env.SMTP_USER || "";
export const SMTP_PASS = process.env.SMTP_PASS || "";
export const MAIL_FROM = process.env.MAIL_FROM || "";
export const MAIL_TO_RECIPIENTS = parseRecipients(process.env.MAIL_TO);
export const ALERT_COOLDOWN_MINUTES = Number(process.env.ALERT_COOLDOWN_MINUTES || "30");
export const DEBUG = parseBoolean(process.env.DEBUG, false);
const LEGACY_CURRENCY_NAME = process.env.CURRENCY_NAME;
export const CURRENCIES = parseCurrencies(process.env.CURRENCIES, LEGACY_CURRENCY_NAME || "英镑");
export const ALERT_CURRENCIES = parseAlertCurrencies(process.env.ALERT_CURRENCIES, CURRENCIES);
