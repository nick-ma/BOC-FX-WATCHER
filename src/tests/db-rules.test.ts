import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { getQuoteWindowExtrema, getTodayHistoricalExtrema, initDb, QUOTE_TABLE_NAME } from "../db";

function makeDb(): Database.Database {
  const db = new Database(":memory:");
  initDb(db);
  return db;
}

function seedQuote(
  db: Database.Database,
  currencyName: string,
  publishDate: string,
  publishTime: string,
  spotSell: number,
): void {
  db.prepare(`
    INSERT INTO "${QUOTE_TABLE_NAME}"(
      currency_name, spot_buy, cash_buy, spot_sell, cash_sell, boc_conversion_price, publish_date, publish_time, fetched_at
    ) VALUES (?,?,?,?,?,?,?,?,?)
  `).run(currencyName, null, null, spotSell, null, null, publishDate, publishTime, `${publishDate} ${publishTime}`);
}

test("getTodayHistoricalExtrema excludes current publish_time", () => {
  const db = makeDb();
  try {
    seedQuote(db, "英镑", "2026-03-04", "09:00:00", 100);
    seedQuote(db, "英镑", "2026-03-04", "10:00:00", 110);

    const extrema = getTodayHistoricalExtrema(db, "英镑", "2026-03-04", "10:00:00");
    assert.equal(extrema.sample_count, 1);
    assert.equal(extrema.min_spot_sell, 100);
    assert.equal(extrema.max_spot_sell, 100);
  } finally {
    db.close();
  }
});

test("getQuoteWindowExtrema supports yesterday-backward windows", () => {
  const db = makeDb();
  try {
    seedQuote(db, "英镑", "2026-03-01", "09:00:00", 101);
    seedQuote(db, "英镑", "2026-03-02", "09:00:00", 102);
    seedQuote(db, "英镑", "2026-03-03", "09:00:00", 103);
    seedQuote(db, "英镑", "2026-03-04", "09:00:00", 104);

    const historical3d = getQuoteWindowExtrema(db, "英镑", "2026-03-01", "2026-03-03");
    assert.equal(historical3d.min_spot_sell, 101);
    assert.equal(historical3d.max_spot_sell, 103);
  } finally {
    db.close();
  }
});
