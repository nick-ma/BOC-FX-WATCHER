import Database from "better-sqlite3";
import { ALERT_CURRENCIES, BOC_URL, CURRENCIES } from "./config";
import { getQuoteWindowExtrema, getTodayHistoricalExtrema, NOTIFICATION_TABLE_NAME, QUOTE_TABLE_NAME } from "./db";
import { fetchHtml } from "./fetcher";
import { debugLog } from "./logging";
import { buildNotificationPayload, evaluateAlertRules, processNotificationQueue, shouldEnqueueByCooldown } from "./notifications";
import { extractQuotes } from "./parser";
import { nowInTimezone } from "./time";
import { OpenRow } from "./types";
import { formatTo3, normalizeDate } from "./utils";

function shiftDate(dateText: string, offsetDays: number): string {
  const match = dateText.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return dateText;
  }

  const date = new Date(`${dateText}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

export function createPoller(db: Database.Database): () => Promise<void> {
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

        const normalizedPublishDate = normalizeDate(quote.publishDate);
        const open = openStmt.get(quote.currencyName, quote.publishDate);
        if (open && quote.spotSell !== null && normalizedPublishDate) {
          if (!ALERT_CURRENCIES.has(quote.currencyName)) {
            debugLog("Alert currency filtered out", quote.currencyName);
            continue;
          }

          const todayWindow = getTodayHistoricalExtrema(db, quote.currencyName, normalizedPublishDate, quote.publishTime);
          const yesterday = shiftDate(normalizedPublishDate, -1);
          const day3Window = getQuoteWindowExtrema(db, quote.currencyName, shiftDate(normalizedPublishDate, -3), yesterday);
          const day7Window = getQuoteWindowExtrema(db, quote.currencyName, shiftDate(normalizedPublishDate, -7), yesterday);
          const day30Window = getQuoteWindowExtrema(db, quote.currencyName, shiftDate(normalizedPublishDate, -30), yesterday);

          const matches = evaluateAlertRules({
            quote,
            todayWindow,
            day3Window,
            day7Window,
            day30Window,
            openSpotSell: open.spot_sell,
          });

          if (matches.length > 0) {
            const nowMs = Date.now();
            if (shouldEnqueueByCooldown(db, quote.currencyName, nowMs)) {
              for (const match of matches) {
                const payload = buildNotificationPayload(quote, match, open.spot_sell);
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
                console.log(
                  "ALERT-QUEUED",
                  quote.currencyName,
                  payload.ruleId,
                  formatTo3(payload.diff),
                  quote.spotSell,
                  open.spot_sell,
                );
              }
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
