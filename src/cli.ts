import * as dotenv from "dotenv";
dotenv.config();

import { createReadStream, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { runForeground } from "./index";

const ROOT_DIR = path.resolve(__dirname, "..");
const RUNTIME_DIR = path.join(ROOT_DIR, ".runtime");
const PID_FILE = path.join(RUNTIME_DIR, "watcher.pid");
const LOG_FILE = path.join(RUNTIME_DIR, "watcher.log");

function ensureRuntimeDir(): void {
  if (!existsSync(RUNTIME_DIR)) {
    mkdirSync(RUNTIME_DIR, { recursive: true });
  }
}

function readPid(): number | null {
  if (!existsSync(PID_FILE)) {
    return null;
  }

  const raw = readFileSync(PID_FILE, "utf8").trim();
  if (!raw) {
    return null;
  }

  const pid = Number(raw);
  if (!Number.isInteger(pid) || pid <= 0) {
    return null;
  }

  return pid;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function removePidFile(): void {
  if (existsSync(PID_FILE)) {
    rmSync(PID_FILE);
  }
}

function resolveWatcherEntry(): string {
  const built = path.join(ROOT_DIR, "dist", "index.js");
  return built;
}

function writePid(pid: number): void {
  writeFileSync(PID_FILE, `${pid}\n`, "utf8");
}

function startService(): void {
  ensureRuntimeDir();
  const existing = readPid();
  if (existing && isProcessAlive(existing)) {
    console.log(`Service already running (pid=${existing})`);
    return;
  }

  if (existing) {
    removePidFile();
  }

  const entry = resolveWatcherEntry();
  if (!existsSync(entry)) {
    console.error("dist/index.js not found. Run: npm run build");
    process.exit(1);
  }

  const logFd = openSync(LOG_FILE, fsConstants.O_CREAT | fsConstants.O_APPEND | fsConstants.O_WRONLY, 0o644);
  const child = spawn(process.execPath, [entry], {
    cwd: ROOT_DIR,
    detached: true,
    stdio: ["ignore", logFd, logFd],
  });

  child.unref();

  if (!child.pid) {
    console.error("Failed to start service");
    process.exit(1);
  }

  writePid(child.pid);
  console.log(`Service started (pid=${child.pid})`);
  console.log(`Logs: ${LOG_FILE}`);
}

async function stopService(): Promise<void> {
  const pid = readPid();
  if (!pid) {
    console.log("Service is not running (no pid file)");
    return;
  }

  if (!isProcessAlive(pid)) {
    console.log(`Stale pid file found (pid=${pid}), cleaning up`);
    removePidFile();
    return;
  }

  process.kill(pid, "SIGTERM");

  const timeoutMs = 5000;
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (!isProcessAlive(pid)) {
      removePidFile();
      console.log(`Service stopped (pid=${pid})`);
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  process.kill(pid, "SIGKILL");
  removePidFile();
  console.log(`Service force stopped (pid=${pid})`);
}

function showStatus(): void {
  const pid = readPid();
  if (!pid) {
    console.log("Service status: stopped");
    return;
  }

  if (!isProcessAlive(pid)) {
    console.log(`Service status: stopped (stale pid=${pid})`);
    removePidFile();
    return;
  }

  console.log(`Service status: running (pid=${pid})`);
  console.log(`Log file: ${LOG_FILE}`);
}

function showLogs(): void {
  if (!existsSync(LOG_FILE)) {
    console.log("No log file found yet");
    return;
  }

  const content = readFileSync(LOG_FILE, "utf8");
  const lines = content.split(/\r?\n/);
  const tail = lines.slice(Math.max(0, lines.length - 200)).join("\n");
  console.log(tail);
}

function followLogs(): void {
  if (!existsSync(LOG_FILE)) {
    console.log("No log file found yet");
    return;
  }

  let offset = statSync(LOG_FILE).size;
  console.log(`Following ${LOG_FILE} (Ctrl+C to exit)`);
  const timer = setInterval(() => {
    const size = statSync(LOG_FILE).size;
    if (size <= offset) {
      return;
    }

    const stream = createReadStream(LOG_FILE, { start: offset, end: size - 1, encoding: "utf8" });
    stream.pipe(process.stdout);
    offset = size;
  }, 500);

  process.on("SIGINT", () => {
    clearInterval(timer);
    process.exit(0);
  });
}

function printUsage(): void {
  console.log("Usage: node dist/cli.js <command>");
  console.log("");
  console.log("Commands:");
  console.log("  start       Start service in background");
  console.log("  stop        Stop background service");
  console.log("  restart     Restart background service");
  console.log("  status      Show service status");
  console.log("  logs        Show recent logs (last 200 lines)");
  console.log("  logs -f     Follow logs");
  console.log("  run         Run in foreground");
}

async function main(): Promise<void> {
  const command = process.argv[2];
  const arg = process.argv[3];

  switch (command) {
    case "start":
      startService();
      return;
    case "stop":
      await stopService();
      return;
    case "restart":
      await stopService();
      startService();
      return;
    case "status":
      showStatus();
      return;
    case "logs":
      if (arg === "-f" || arg === "--follow") {
        followLogs();
      } else {
        showLogs();
      }
      return;
    case "run":
    case "foreground":
      runForeground();
      return;
    default:
      printUsage();
      process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("Service CLI failed", error);
  process.exit(1);
});
