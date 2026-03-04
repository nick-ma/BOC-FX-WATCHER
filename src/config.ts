import * as dotenv from "dotenv";

dotenv.config();

function parseBoolean(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined) {
    return defaultValue;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function parseNumber(value: string | undefined, defaultValue: number, name: string): number {
  if (value === undefined || !value.trim()) {
    return defaultValue;
  }

  const n = Number(value);
  if (!Number.isFinite(n)) {
    console.warn(`Invalid numeric value for ${name}: '${value}', fallback to ${defaultValue}.`);
    return defaultValue;
  }

  return n;
}

function parseOptionalNumber(value: string | undefined, name: string): number | null {
  if (value === undefined || !value.trim()) {
    return null;
  }

  const n = Number(value);
  if (!Number.isFinite(n)) {
    console.warn(`Invalid numeric value for ${name}: '${value}', rule may be disabled.`);
    return null;
  }

  return n;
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

function parseTimeToMinutes(value: string | undefined, fallback: string): { raw: string; minutes: number } {
  const source = value && value.trim() ? value.trim() : fallback;
  const match = source.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    console.warn(`Invalid time value '${source}', fallback to '${fallback}'. Expected HH:mm format.`);
    const fallbackMatch = fallback.match(/^(\d{1,2}):(\d{2})$/);
    if (!fallbackMatch) {
      return { raw: fallback, minutes: 0 };
    }

    const fallbackHour = Number(fallbackMatch[1]);
    const fallbackMinute = Number(fallbackMatch[2]);
    return { raw: fallback, minutes: fallbackHour * 60 + fallbackMinute };
  }

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    console.warn(`Invalid time value '${source}', fallback to '${fallback}'. Expected 00:00-23:59.`);
    const fallbackMatch = fallback.match(/^(\d{1,2}):(\d{2})$/);
    if (!fallbackMatch) {
      return { raw: fallback, minutes: 0 };
    }

    const fallbackHour = Number(fallbackMatch[1]);
    const fallbackMinute = Number(fallbackMatch[2]);
    return { raw: fallback, minutes: fallbackHour * 60 + fallbackMinute };
  }

  return { raw: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`, minutes: hour * 60 + minute };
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
const SERVICE_START = parseTimeToMinutes(process.env.BOC_EXCHANGE_SERVICE_START, "07:00");
const SERVICE_END = parseTimeToMinutes(process.env.BOC_EXCHANGE_SERVICE_END, "23:00");
export const BOC_EXCHANGE_SERVICE_START = SERVICE_START.raw;
export const BOC_EXCHANGE_SERVICE_END = SERVICE_END.raw;
export const BOC_EXCHANGE_SERVICE_START_MINUTES = SERVICE_START.minutes;
export const BOC_EXCHANGE_SERVICE_END_MINUTES = SERVICE_END.minutes;
export const DEBUG = parseBoolean(process.env.DEBUG, false);
const LEGACY_CURRENCY_NAME = process.env.CURRENCY_NAME;
export const CURRENCIES = parseCurrencies(process.env.CURRENCIES, LEGACY_CURRENCY_NAME || "英镑");
export const ALERT_CURRENCIES = parseAlertCurrencies(process.env.ALERT_CURRENCIES, CURRENCIES);

export const ALERT_RULE_TODAY_ENABLED = parseBoolean(process.env.ALERT_RULE_TODAY_ENABLED, false);
export const ALERT_RULE_TODAY_DELTA_MIN = parseNumber(process.env.ALERT_RULE_TODAY_DELTA_MIN, 0, "ALERT_RULE_TODAY_DELTA_MIN");
export const ALERT_RULE_TODAY_MIN_SAMPLES = Math.max(
  0,
  Math.floor(parseNumber(process.env.ALERT_RULE_TODAY_MIN_SAMPLES, 10, "ALERT_RULE_TODAY_MIN_SAMPLES")),
);

export const ALERT_RULE_3D_ENABLED = parseBoolean(process.env.ALERT_RULE_3D_ENABLED, false);
export const ALERT_RULE_3D_DELTA_MIN = parseNumber(process.env.ALERT_RULE_3D_DELTA_MIN, 0, "ALERT_RULE_3D_DELTA_MIN");

export const ALERT_RULE_7D_ENABLED = parseBoolean(process.env.ALERT_RULE_7D_ENABLED, false);
export const ALERT_RULE_7D_DELTA_MIN = parseNumber(process.env.ALERT_RULE_7D_DELTA_MIN, 0, "ALERT_RULE_7D_DELTA_MIN");

export const ALERT_RULE_30D_ENABLED = parseBoolean(process.env.ALERT_RULE_30D_ENABLED, false);
export const ALERT_RULE_30D_DELTA_MIN = parseNumber(process.env.ALERT_RULE_30D_DELTA_MIN, 0, "ALERT_RULE_30D_DELTA_MIN");

const FIXED_BAND_LOWER = parseOptionalNumber(process.env.ALERT_RULE_FIXED_LOWER_LIMIT, "ALERT_RULE_FIXED_LOWER_LIMIT");
const FIXED_BAND_UPPER = parseOptionalNumber(process.env.ALERT_RULE_FIXED_UPPER_LIMIT, "ALERT_RULE_FIXED_UPPER_LIMIT");
const FIXED_BAND_SWITCH = parseBoolean(process.env.ALERT_RULE_FIXED_BAND_ENABLED, false);

export const ALERT_RULE_FIXED_LOWER_LIMIT = FIXED_BAND_LOWER;
export const ALERT_RULE_FIXED_UPPER_LIMIT = FIXED_BAND_UPPER;
export const ALERT_RULE_FIXED_BAND_ENABLED = (() => {
  if (!FIXED_BAND_SWITCH) {
    return false;
  }

  if (FIXED_BAND_LOWER === null || FIXED_BAND_UPPER === null) {
    console.warn("ALERT_RULE_FIXED_BAND_ENABLED=true but fixed limits are missing/invalid, disable fixed-band rule.");
    return false;
  }

  if (FIXED_BAND_UPPER < FIXED_BAND_LOWER) {
    console.warn("Fixed-band limits invalid: upper < lower, disable fixed-band rule.");
    return false;
  }

  return true;
})();

export const API_ENABLED = parseBoolean(process.env.API_ENABLED, true);
export const API_HOST = process.env.API_HOST || "0.0.0.0";
export const API_PORT = Math.floor(parseNumber(process.env.API_PORT, 8787, "API_PORT"));

export const BKND_ENABLED = parseBoolean(process.env.BKND_ENABLED, false);
export const BKND_HOST = process.env.BKND_HOST || "127.0.0.1";
export const BKND_PORT = Math.floor(parseNumber(process.env.BKND_PORT, 1337, "BKND_PORT"));
export const BKND_MODE = (process.env.BKND_MODE || "code").toLowerCase();
export const BKND_DB_URL = process.env.BKND_DB_URL || `file:${SQLITE_PATH}`;
