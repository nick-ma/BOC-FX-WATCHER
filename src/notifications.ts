import Database from "better-sqlite3";
import nodemailer from "nodemailer";
import {
  ALERT_COOLDOWN_MINUTES,
  ALERT_EMAIL_ENABLED,
  BOC_EXCHANGE_SERVICE_END,
  BOC_EXCHANGE_SERVICE_END_MINUTES,
  BOC_EXCHANGE_SERVICE_START,
  BOC_EXCHANGE_SERVICE_START_MINUTES,
  ALERT_THRESHOLD,
  ALERT_RULE_30D_DELTA_MIN,
  ALERT_RULE_30D_ENABLED,
  ALERT_RULE_3D_DELTA_MIN,
  ALERT_RULE_3D_ENABLED,
  ALERT_RULE_7D_DELTA_MIN,
  ALERT_RULE_7D_ENABLED,
  ALERT_RULE_FIXED_BAND_ENABLED,
  ALERT_RULE_FIXED_LOWER_LIMIT,
  ALERT_RULE_FIXED_UPPER_LIMIT,
  ALERT_RULE_TODAY_DELTA_MIN,
  ALERT_RULE_TODAY_ENABLED,
  ALERT_RULE_TODAY_MIN_SAMPLES,
  MAIL_FROM,
  MAIL_TO_RECIPIENTS,
  SMTP_HOST,
  SMTP_PASS,
  SMTP_PORT,
  SMTP_SECURE,
  SMTP_USER,
} from "./config";
import { NOTIFICATION_TABLE_NAME } from "./db";
import { debugLog } from "./logging";
import { currentMinutesInTimezone, nowInTimezone } from "./time";
import { AlertRuleMatch, NotificationPayload, NotificationRow, Quote, QuoteWindowRow } from "./types";
import { formatTo3 } from "./utils";

let mailTransporter: nodemailer.Transporter | null = null;

export function canSendEmail(): boolean {
  if (!ALERT_EMAIL_ENABLED) {
    return false;
  }

  return Boolean(SMTP_HOST && SMTP_PORT > 0 && SMTP_USER && SMTP_PASS && MAIL_FROM && MAIL_TO_RECIPIENTS.length > 0);
}

function isWithinExchangeServiceHours(): boolean {
  const nowMinutes = currentMinutesInTimezone();
  const start = BOC_EXCHANGE_SERVICE_START_MINUTES;
  const end = BOC_EXCHANGE_SERVICE_END_MINUTES;

  if (start <= end) {
    return nowMinutes >= start && nowMinutes <= end;
  }

  return nowMinutes >= start || nowMinutes <= end;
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

export function buildNotificationPayload(quote: Quote, match: AlertRuleMatch, openSpotSell: number): NotificationPayload {
  const thresholdKey = match.threshold.toFixed(6);
  const dedupeKey = `${quote.currencyName}|${quote.publishDate}|${quote.publishTime}|rule:${match.ruleId}|threshold:${thresholdKey}`;
  const subject = `[BOC Watcher] ${quote.currencyName} ${match.ruleId} alert ${quote.spotSell}`;
  const bodyText = [
    "FX rule alert",
    `ruleId: ${match.ruleId}`,
    `reason: ${match.reason}`,
    `publishDate: ${quote.publishDate}`,
    `publishTime: ${quote.publishTime}`,
    `currency: ${quote.currencyName}`,
    `spotSell: ${quote.spotSell}`,
    `openSpotSell: ${openSpotSell}`,
    `diff: ${formatTo3(match.diff)}`,
    `threshold: ${match.threshold}`,
    `fetchedAt: ${nowInTimezone()}`,
  ].join("\n");

  return {
    dedupeKey,
    currencyName: quote.currencyName,
    publishDate: quote.publishDate,
    publishTime: quote.publishTime,
    ruleId: match.ruleId,
    diff: match.diff,
    threshold: match.threshold,
    spotSell: quote.spotSell as number,
    openSpotSell,
    subject,
    bodyText,
  };
}

function addWindowBreakRule(
  matches: AlertRuleMatch[],
  ruleId: string,
  enabled: boolean,
  deltaMin: number,
  currentSpotSell: number,
  window: QuoteWindowRow,
): void {
  if (!enabled) {
    return;
  }

  if (window.max_spot_sell === null || window.min_spot_sell === null) {
    return;
  }

  if (currentSpotSell > window.max_spot_sell) {
    const diff = currentSpotSell - window.max_spot_sell;
    if (diff >= deltaMin) {
      matches.push({
        ruleId,
        threshold: deltaMin,
        diff,
        reason: `spotSell(${formatTo3(currentSpotSell)}) > max(${formatTo3(window.max_spot_sell)})`,
      });
    }
    return;
  }

  if (currentSpotSell < window.min_spot_sell) {
    const diff = window.min_spot_sell - currentSpotSell;
    if (diff >= deltaMin) {
      matches.push({
        ruleId,
        threshold: deltaMin,
        diff,
        reason: `spotSell(${formatTo3(currentSpotSell)}) < min(${formatTo3(window.min_spot_sell)})`,
      });
    }
  }
}

export function evaluateAlertRules(params: {
  quote: Quote;
  todayWindow: QuoteWindowRow;
  day3Window: QuoteWindowRow;
  day7Window: QuoteWindowRow;
  day30Window: QuoteWindowRow;
  openSpotSell: number;
}): AlertRuleMatch[] {
  const { quote, todayWindow, day3Window, day7Window, day30Window, openSpotSell } = params;
  if (quote.spotSell === null) {
    return [];
  }

  const matches: AlertRuleMatch[] = [];
  const currentSpotSell = quote.spotSell;

  const todaySampleCount = todayWindow.sample_count || 0;
  if (todaySampleCount > ALERT_RULE_TODAY_MIN_SAMPLES) {
    addWindowBreakRule(matches, "today-break", ALERT_RULE_TODAY_ENABLED, ALERT_RULE_TODAY_DELTA_MIN, currentSpotSell, todayWindow);
  }
  addWindowBreakRule(matches, "3d-break", ALERT_RULE_3D_ENABLED, ALERT_RULE_3D_DELTA_MIN, currentSpotSell, day3Window);
  addWindowBreakRule(matches, "7d-break", ALERT_RULE_7D_ENABLED, ALERT_RULE_7D_DELTA_MIN, currentSpotSell, day7Window);
  addWindowBreakRule(matches, "30d-break", ALERT_RULE_30D_ENABLED, ALERT_RULE_30D_DELTA_MIN, currentSpotSell, day30Window);

  if (ALERT_RULE_FIXED_BAND_ENABLED && ALERT_RULE_FIXED_LOWER_LIMIT !== null && ALERT_RULE_FIXED_UPPER_LIMIT !== null) {
    if (currentSpotSell < ALERT_RULE_FIXED_LOWER_LIMIT) {
      matches.push({
        ruleId: "fixed-band-lower",
        threshold: ALERT_RULE_FIXED_LOWER_LIMIT,
        diff: ALERT_RULE_FIXED_LOWER_LIMIT - currentSpotSell,
        reason: `spotSell(${formatTo3(currentSpotSell)}) < lower(${formatTo3(ALERT_RULE_FIXED_LOWER_LIMIT)})`,
      });
    } else if (currentSpotSell > ALERT_RULE_FIXED_UPPER_LIMIT) {
      matches.push({
        ruleId: "fixed-band-upper",
        threshold: ALERT_RULE_FIXED_UPPER_LIMIT,
        diff: currentSpotSell - ALERT_RULE_FIXED_UPPER_LIMIT,
        reason: `spotSell(${formatTo3(currentSpotSell)}) > upper(${formatTo3(ALERT_RULE_FIXED_UPPER_LIMIT)})`,
      });
    }
  }

  const legacyDiff = Math.abs(currentSpotSell - openSpotSell);
  if (legacyDiff > ALERT_THRESHOLD) {
    matches.push({
      ruleId: "legacy-open-threshold",
      threshold: ALERT_THRESHOLD,
      diff: legacyDiff,
      reason: `abs(spotSell-openSpotSell) > ALERT_THRESHOLD`,
    });
  }

  return matches;
}

export function shouldEnqueueByCooldown(db: Database.Database, currencyName: string, nowMs: number): boolean {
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

export async function processNotificationQueue(db: Database.Database): Promise<void> {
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

  if (!isWithinExchangeServiceHours()) {
    debugLog("Notification queue paused outside BOC exchange service hours", {
      count: pending.length,
      serviceStart: BOC_EXCHANGE_SERVICE_START,
      serviceEnd: BOC_EXCHANGE_SERVICE_END,
    });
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

export function logEmailConfigWarnings(): void {
  if (!ALERT_EMAIL_ENABLED) {
    return;
  }

  if (!canSendEmail()) {
    console.warn("ALERT email enabled but SMTP/MAIL settings are incomplete. Notifications will remain pending.");
  }
}
