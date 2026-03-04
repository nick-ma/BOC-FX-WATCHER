import Database from "better-sqlite3";
import {
  API_ENABLED,
  API_HOST,
  API_PORT,
  BKND_DB_URL,
  BKND_ENABLED,
  BKND_HOST,
  BKND_MODE,
  BKND_PORT,
  ALERT_CURRENCIES,
  ALERT_THRESHOLD,
  BOC_URL,
  BOC_EXCHANGE_SERVICE_END,
  BOC_EXCHANGE_SERVICE_START,
  CURRENCIES,
  DEBUG,
  FETCH_CONNECT_TIMEOUT_MS,
  FETCH_RETRIES,
  FETCH_RETRY_BASE_DELAY_MS,
  FETCH_TIMEOUT_MS,
  MAIL_TO_RECIPIENTS,
  POLL_INTERVAL,
  SQLITE_PATH,
  TIMEZONE,
} from "./config";
import { startApiServer } from "./api";
import { startBkndSidecar } from "./bknd-sidecar";
import { initDb } from "./db";
import { debugLog } from "./logging";
import { logEmailConfigWarnings } from "./notifications";
import { createPoller } from "./poller";
import { ensureParentDir } from "./storage";

export function startWatcher(): { stop: () => void } {
  ensureParentDir(SQLITE_PATH);
  const db = new Database(SQLITE_PATH);
  initDb(db);
  const api = startApiServer(db);
  const bknd = startBkndSidecar();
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
    ALERT_CURRENCIES: [...ALERT_CURRENCIES],
    BOC_EXCHANGE_SERVICE_START,
    BOC_EXCHANGE_SERVICE_END,
    MAIL_TO_RECIPIENTS,
    API_ENABLED,
    API_HOST,
    API_PORT,
    BKND_ENABLED,
    BKND_HOST,
    BKND_PORT,
    BKND_MODE,
    BKND_DB_URL,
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
    api.stop();
    bknd.stop();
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
