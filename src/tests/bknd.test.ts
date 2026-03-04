import test from "node:test";
import assert from "node:assert/strict";
import { createBkndArgs } from "../bknd-sidecar";

test("bknd sidecar args include required runtime options", () => {
  process.env.BKND_PORT = "1444";
  process.env.BKND_DB_URL = "file:./data/test.sqlite";

  const args = createBkndArgs();
  assert.equal(args.includes("run"), true);
  assert.equal(args.includes("--server"), true);
  assert.equal(args.includes("node"), true);
  assert.equal(args.includes("--config"), true);
  assert.equal(args.includes("bknd.config.cjs"), true);
  assert.equal(args.includes("--no-open"), true);
});
