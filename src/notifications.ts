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
import { NotificationPayload, NotificationRow, Quote } from "./types";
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

export function buildNotificationPayload(quote: Quote, diff: number, openSpotSell: number): NotificationPayload {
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
