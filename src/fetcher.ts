import { setTimeout as sleep } from "node:timers/promises";
import { Agent, fetch } from "undici";
import iconv from "iconv-lite";
import { FETCH_CONNECT_TIMEOUT_MS, FETCH_RETRIES, FETCH_RETRY_BASE_DELAY_MS, FETCH_TIMEOUT_MS } from "./config";
import { debugLog } from "./logging";

const HTTP_AGENT = new Agent({
  connectTimeout: FETCH_CONNECT_TIMEOUT_MS,
  autoSelectFamily: true,
});

function decodeHtmlBuffer(buf: Buffer): string {
  const utf8Text = buf.toString("utf8");
  if (utf8Text.includes("货币名称") || utf8Text.includes("发布时间") || utf8Text.includes("中国银行")) {
    return utf8Text;
  }

  const gbkText = iconv.decode(buf, "gbk");
  if (gbkText.includes("货币名称") || gbkText.includes("发布时间") || gbkText.includes("中国银行")) {
    return gbkText;
  }

  return gbkText;
}

export async function fetchHtml(url: string): Promise<string> {
  const attempts = Math.max(1, FETCH_RETRIES + 1);
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      debugLog("Fetch start", { url, attempt, attempts, timeoutMs: FETCH_TIMEOUT_MS, connectTimeoutMs: FETCH_CONNECT_TIMEOUT_MS });
      const res = await fetch(url, {
        headers: { "User-Agent": "boc-watcher" },
        signal: controller.signal,
        dispatcher: HTTP_AGENT,
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const ab = await res.arrayBuffer();
      const buf = Buffer.from(ab);
      debugLog("Fetch success", { attempt, bytes: buf.length });
      return decodeHtmlBuffer(buf);
    } catch (error) {
      lastError = error;
      if (attempt >= attempts) {
        break;
      }

      const backoffMs = FETCH_RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
      console.warn(`Fetch attempt ${attempt}/${attempts} failed; retry in ${backoffMs}ms`, {
        error,
        connectTimeoutMs: FETCH_CONNECT_TIMEOUT_MS,
      });
      await sleep(backoffMs);
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Unknown fetch error");
}
