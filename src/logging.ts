import { DEBUG } from "./config";

export function debugLog(...args: unknown[]): void {
  if (!DEBUG) {
    return;
  }

  console.log("[DEBUG]", ...args);
}
