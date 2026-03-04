import { spawn, ChildProcessWithoutNullStreams } from "node:child_process";
import {
  BKND_DB_URL,
  BKND_ENABLED,
  BKND_HOST,
  BKND_MODE,
  BKND_PORT,
} from "./config";
import { debugLog } from "./logging";

export type BkndSidecarHandle = {
  stop: () => void;
};

export function createBkndArgs(): string[] {
  return [
    "bknd",
    "run",
    "--server",
    "node",
    "--config",
    "bknd.config.cjs",
    "--port",
    String(BKND_PORT),
    "--db-url",
    BKND_DB_URL,
    "--no-open",
  ];
}

function pipePrefixed(child: ChildProcessWithoutNullStreams, stream: "stdout" | "stderr", prefix: string): void {
  child[stream].on("data", (buffer: Buffer) => {
    const text = buffer.toString("utf8").trim();
    if (!text) {
      return;
    }
    if (stream === "stderr") {
      console.error(prefix, text);
    } else {
      console.log(prefix, text);
    }
  });
}

export function startBkndSidecar(): BkndSidecarHandle {
  if (!BKND_ENABLED) {
    debugLog("BKND sidecar disabled by BKND_ENABLED=false");
    return { stop: () => undefined };
  }

  const args = createBkndArgs();
  const child = spawn("npx", args, {
    env: {
      ...process.env,
      BKND_MODE,
      BKND_HOST,
      BKND_PORT: String(BKND_PORT),
      BKND_DB_URL,
    },
    stdio: "pipe",
  });

  pipePrefixed(child, "stdout", "[BKND]");
  pipePrefixed(child, "stderr", "[BKND]");

  child.on("exit", (code, signal) => {
    console.warn("BKND sidecar exited", { code, signal });
  });

  console.log(`BKND sidecar started at http://${BKND_HOST}:${BKND_PORT}`);

  const stop = (): void => {
    if (!child.killed) {
      child.kill("SIGTERM");
    }
  };

  return { stop };
}
