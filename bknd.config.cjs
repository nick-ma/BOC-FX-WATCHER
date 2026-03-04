require("dotenv").config();

const { em, entity, text, number } = require("bknd");
const { nodeSqlite } = require("bknd/adapter/node");

const dbUrl = process.env.BKND_DB_URL || process.env.SQLITE_PATH || "./data/quotes.sqlite";
const sqliteUrl = dbUrl.startsWith("file:") ? dbUrl : `file:${dbUrl}`;
const mode = (process.env.BKND_MODE || "code").toLowerCase() === "db" ? "db" : "code";

const schema = em({
  fx_quotes: entity("fx_quotes", {
    currency_name: text(),
    spot_buy: number(),
    cash_buy: number(),
    spot_sell: number(),
    cash_sell: number(),
    boc_conversion_price: number(),
    publish_date: text(),
    publish_time: text(),
    fetched_at: text(),
  }),
  fx_notifications: entity("fx_notifications", {
    dedupe_key: text(),
    currency_name: text(),
    publish_date: text(),
    publish_time: text(),
    rule_id: text(),
    diff: number(),
    threshold: number(),
    spot_sell: number(),
    open_spot_sell: number(),
    subject: text(),
    body_text: text(),
    status: text(),
    attempts: number(),
    max_attempts: number(),
    next_attempt_at_ms: number(),
    sent_at_ms: number(),
    last_error: text(),
    created_at: text(),
    updated_at: text(),
    locked_at_ms: number(),
  }),
});

module.exports = {
  connection: nodeSqlite({
    url: sqliteUrl,
    onCreateConnection: (db) => {
      db.exec("PRAGMA journal_mode = WAL;");
    },
  }),
  options: {
    mode,
    manager: {
      secrets: process.env,
    },
  },
  config: {
    data: schema.toJSON(),
  },
};
