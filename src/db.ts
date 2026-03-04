import Database from "better-sqlite3";
import { CURRENCIES } from "./config";
import { nowInTimezone } from "./time";

export const QUOTE_TABLE_NAME = "fx_quotes";
export const NOTIFICATION_TABLE_NAME = "fx_notifications";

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

export function initDb(db: Database.Database): void {
  createQuoteTable(db);
  createNotificationTable(db);

  migrateLegacyQuotes(db, "gbp-cny");
  migrateLegacyQuotes(db, "gbp-cny_old");
  if (tableExists(db, `${QUOTE_TABLE_NAME}_legacy`)) {
    migrateLegacyQuotes(db, `${QUOTE_TABLE_NAME}_legacy`);
  }
}
