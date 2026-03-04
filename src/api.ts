import Database from "better-sqlite3";
import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { API_ENABLED, API_HOST, API_PORT } from "./config";
import { queryQuotes } from "./db";
import { debugLog } from "./logging";
import { QuoteQuery } from "./types";
import { normalizeDate, normalizeTime } from "./utils";

type ValidationResult = {
  ok: true;
  value: QuoteQuery;
} | {
  ok: false;
  errors: Record<string, string>;
};

function parsePositiveInt(value: string | null, defaultValue: number): number {
  if (!value || !value.trim()) {
    return defaultValue;
  }

  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    return NaN;
  }

  return n;
}

function validateQuery(url: URL): ValidationResult {
  const errors: Record<string, string> = {};
  const page = parsePositiveInt(url.searchParams.get("page"), 1);
  const pageSize = parsePositiveInt(url.searchParams.get("pageSize"), 20);

  if (!Number.isFinite(page) || page < 1) {
    errors.page = "page must be an integer >= 1";
  }

  if (!Number.isFinite(pageSize) || pageSize < 1 || pageSize > 200) {
    errors.pageSize = "pageSize must be an integer in [1, 200]";
  }

  const currencyName = url.searchParams.get("currencyName")?.trim() || undefined;

  const startDateRaw = url.searchParams.get("startDate");
  const endDateRaw = url.searchParams.get("endDate");
  const startDate = startDateRaw ? normalizeDate(startDateRaw) : null;
  const endDate = endDateRaw ? normalizeDate(endDateRaw) : null;
  if (startDateRaw && !startDate) {
    errors.startDate = "startDate must be YYYY-MM-DD";
  }
  if (endDateRaw && !endDate) {
    errors.endDate = "endDate must be YYYY-MM-DD";
  }
  if (startDate && endDate && startDate > endDate) {
    errors.dateRange = "startDate must be <= endDate";
  }

  const startTimeRaw = url.searchParams.get("startTime");
  const endTimeRaw = url.searchParams.get("endTime");
  const startTime = startTimeRaw ? normalizeTime(startTimeRaw) : null;
  const endTime = endTimeRaw ? normalizeTime(endTimeRaw) : null;
  if (startTimeRaw && !startTime) {
    errors.startTime = "startTime must be HH:mm or HH:mm:ss";
  }
  if (endTimeRaw && !endTime) {
    errors.endTime = "endTime must be HH:mm or HH:mm:ss";
  }
  if (startTime && endTime && startTime > endTime) {
    errors.timeRange = "startTime must be <= endTime";
  }

  if (Object.keys(errors).length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      page,
      pageSize,
      currencyName,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      startTime: startTime || undefined,
      endTime: endTime || undefined,
    },
  };
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(body);
}

function createHandler(db: Database.Database) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    const requestUrl = new URL(req.url || "/", "http://localhost");

    if (requestUrl.pathname !== "/api/quotes") {
      sendJson(res, 404, { error: "not_found" });
      return;
    }

    if (req.method !== "GET") {
      sendJson(res, 405, { error: "method_not_allowed" });
      return;
    }

    const validated = validateQuery(requestUrl);
    if (!validated.ok) {
      sendJson(res, 400, {
        error: "invalid_query",
        details: validated.errors,
      });
      return;
    }

    try {
      const { total, items } = queryQuotes(db, validated.value);
      sendJson(res, 200, {
        page: validated.value.page,
        pageSize: validated.value.pageSize,
        total,
        items,
      });
    } catch (error) {
      console.error("API query failed", { error });
      sendJson(res, 500, { error: "internal_error" });
    }
  };
}

export function startApiServer(db: Database.Database): { stop: () => void } {
  return startApiServerWithOptions(db, {});
}

export function startApiServerWithOptions(
  db: Database.Database,
  options: { host?: string; port?: number },
): { stop: () => void; server: Server } {
  if (!API_ENABLED) {
    debugLog("API disabled by API_ENABLED=false");
    const disabledServer = createServer((_req, res) => {
      sendJson(res, 503, { error: "api_disabled" });
    });
    return { stop: () => undefined, server: disabledServer };
  }

  const listenHost = options.host || API_HOST;
  const listenPort = options.port ?? API_PORT;
  const server: Server = createServer(createHandler(db));
  server.listen(listenPort, listenHost, () => {
    console.log(`API listening on http://${listenHost}:${listenPort}`);
  });

  const stop = (): void => {
    server.close((error) => {
      if (error) {
        console.error("API server close failed", { error });
      }
    });
  };

  return { stop, server };
}
