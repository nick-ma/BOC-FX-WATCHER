import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { initDb, QUOTE_TABLE_NAME } from "../db";

type ApiModule = {
  startApiServerWithOptions: (
    db: Database.Database,
    options: { host?: string; port?: number },
  ) => { stop: () => void; server: { address: () => string | { port: number } | null } };
};

function loadApiModule(): ApiModule {
  const configPath = require.resolve("../config");
  const apiPath = require.resolve("../api");
  delete require.cache[configPath];
  delete require.cache[apiPath];
  return require("../api") as ApiModule;
}

function createDbWithQuotes(): Database.Database {
  const db = new Database(":memory:");
  initDb(db);

  const insert = db.prepare(`
    INSERT INTO "${QUOTE_TABLE_NAME}"(
      currency_name, spot_buy, cash_buy, spot_sell, cash_sell, boc_conversion_price, publish_date, publish_time, fetched_at
    ) VALUES (?,?,?,?,?,?,?,?,?)
  `);

  insert.run("英镑", 900, 890, 910, 910, 905, "2026-03-04", "09:00:00", "2026-03-04 09:00:01");
  insert.run("英镑", 901, 891, 911, 911, 906, "2026-03-04", "10:00:00", "2026-03-04 10:00:01");
  insert.run("美元", 700, 690, 710, 710, 705, "2026-03-03", "11:00:00", "2026-03-03 11:00:01");

  return db;
}

async function startTestServer(db: Database.Database): Promise<{ stop: () => void; baseUrl: string }> {
  process.env.API_ENABLED = "true";
  const { startApiServerWithOptions } = loadApiModule();
  const runtime = startApiServerWithOptions(db, { host: "127.0.0.1", port: 0 });

  await new Promise((resolve) => setTimeout(resolve, 50));
  const address = runtime.server.address();
  if (!address || typeof address === "string") {
    throw new Error("Unexpected server address");
  }

  return {
    stop: runtime.stop,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
}

test("GET /api/quotes supports pagination and filters", async () => {
  const db = createDbWithQuotes();
  const { stop, baseUrl } = await startTestServer(db);

  try {
    const response = await fetch(`${baseUrl}/api/quotes?page=1&pageSize=1&currencyName=英镑`);
    assert.equal(response.status, 200);
    const body = await response.json() as {
      page: number;
      pageSize: number;
      total: number;
      items: Array<{ currency_name: string }>;
    };

    assert.equal(body.page, 1);
    assert.equal(body.pageSize, 1);
    assert.equal(body.total, 2);
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].currency_name, "英镑");
  } finally {
    stop();
    db.close();
  }
});

test("GET /api/quotes returns 400 for invalid query", async () => {
  const db = createDbWithQuotes();
  const { stop, baseUrl } = await startTestServer(db);

  try {
    const response = await fetch(`${baseUrl}/api/quotes?page=0&startDate=bad-date`);
    assert.equal(response.status, 400);
    const body = await response.json() as { error: string; details: Record<string, string> };
    assert.equal(body.error, "invalid_query");
    assert.equal(typeof body.details.page, "string");
    assert.equal(typeof body.details.startDate, "string");
  } finally {
    stop();
    db.close();
  }
});

test("POST /api/quotes is rejected with 405", async () => {
  const db = createDbWithQuotes();
  const { stop, baseUrl } = await startTestServer(db);

  try {
    const response = await fetch(`${baseUrl}/api/quotes`, { method: "POST" });
    assert.equal(response.status, 405);
  } finally {
    stop();
    db.close();
  }
});
