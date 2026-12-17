import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync(new URL("./index.js", import.meta.url), "utf8");
function loadPoll(overrides = {}) {
  const calls = [];
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} },
    apiFetch: async (url, options) => {
      if (url.endsWith("/pending"))
        return overrides.payload || { requests: [{ id: "request-1" }] };
      calls.push(JSON.parse(options.body));
      return { claimed: true, lease_token: "lease-1" };
    },
    claimPrintJob: async (kind, id) => {
      calls.push({ claim: kind, id });
      return true;
    },
    printOrderReceipt: async () => ({
      status: "skipped",
      reason: "historical",
    }),
    executePrintJob: async () => {},
    ...overrides,
  });
  vm.runInContext(
    source.slice(
      source.indexOf("async function pollApiOnce()"),
      source.indexOf("function startApiPolling()"),
    ),
    context,
  );
  return { run: context.pollApiOnce, calls };
}
test("token-owned requests are not claimed or falsely acknowledged", async () => {
  const { run, calls } = loadPoll({
    payload: { requests: [{ id: "request-1", token_usage_id: "token-1" }] },
  });
  await run();
  assert.equal(calls.length, 0);
});
test("skipped request is never acknowledged as printed", async () => {
  const { run, calls } = loadPoll();
  await run();
  assert.equal(
    calls.some(
      (c) => c.kind === "request" && (!c.status || c.status === "printed"),
    ),
    false,
  );
});
test("successful receipt is acknowledged as printed", async () => {
  const { run, calls } = loadPoll({
    printOrderReceipt: async () => ({ status: "printed" }),
  });
  await run();
  assert.equal(
    calls.some((c) => c.kind === "request" && c.status === "printed"),
    true,
  );
});
test("missing token order becomes failed instead of stuck printing", async () => {
  const { run, calls } = loadPoll({
    payload: { token_usage: [{ id: "token-1" }] },
  });
  await run();
  assert.equal(
    calls.some((c) => c.kind === "token_usage" && c.status === "failed"),
    true,
  );
});

test("skipped token receipt is marked failed rather than falsely printed", async () => {
  const { run, calls } = loadPoll({
    payload: {
      token_usage: [{ id: "token-1", source_order: { id: "request-1" } }],
    },
  });
  await run();
  assert.equal(
    calls.some((c) => c.kind === "token_usage" && c.status === "printed"),
    false,
  );
  assert.equal(
    calls.some((c) => c.kind === "token_usage" && c.status === "failed"),
    true,
  );
});

test("physical print failure is acknowledged as failed", async () => {
  const { run, calls } = loadPoll({
    printOrderReceipt: async () => {
      throw new Error("Printer offline");
    },
  });
  await run();
  assert.equal(
    calls.some((c) => c.kind === "request" && c.status === "failed"),
    true,
  );
  assert.equal(
    calls.some((c) => c.kind === "request" && c.status === "printed"),
    false,
  );
});

test("actual receipt function distinguishes skipped, in-flight and confirmed duplicate outcomes", async () => {
  const context = vm.createContext({
    console: { log() {}, error() {} },
    isCurrentIstDay: () => true,
    supabase: null,
    getOrderNumber: () => "ORDER-1",
    claimOrderForPrinting: () => null,
    printedIds: new Set(),
    printedOrderNumbers: new Set(),
  });
  vm.runInContext(
    source.slice(
      source.indexOf("async function printOrderReceipt("),
      source.indexOf("async function loadReceiptOrder"),
    ),
    context,
  );
  assert.equal(
    (await context.printOrderReceipt({ id: "r", token_usage_id: "t" })).reason,
    "token_owned",
  );
  assert.equal(
    (await context.printOrderReceipt({ id: "r" })).reason,
    "in_flight",
  );
  context.printedIds.add("r");
  assert.equal(
    (await context.printOrderReceipt({ id: "r" })).status,
    "already_printed",
  );
  context.isCurrentIstDay = () => false;
  assert.equal(
    (await context.printOrderReceipt({ id: "r" })).reason,
    "historical",
  );
});

test("durable pantry jobs print with their lease, including receipts from earlier days", async () => {
  let options;
  const { run, calls } = loadPoll({
    payload: {
      pantry_jobs: [
        {
          id: "r",
          order: { id: "r", created_at: "2026-01-01", token_usage_id: "t" },
        },
      ],
    },
    printOrderReceipt: async (_order, opts) => {
      options = opts;
      return { status: "printed" };
    },
  });
  await run();
  assert.equal(options?.allowHistorical, true);
  assert.equal(options?.source, "token_usage");
  assert.ok(
    calls.some(
      (c) =>
        c.kind === "pantry" &&
        c.status === "printed" &&
        c.lease_token === "lease-1",
    ),
  );
});
test("durable pantry failures are acknowledged for retry and never marked printed", async () => {
  const { run, calls } = loadPoll({
    payload: { pantry_jobs: [{ id: "r", order: { id: "r" } }] },
    printOrderReceipt: async () => {
      throw new Error("Printer offline");
    },
  });
  await run();
  assert.ok(
    calls.some(
      (c) =>
        c.kind === "pantry" &&
        c.status === "failed" &&
        c.lease_token === "lease-1",
    ),
  );
  assert.equal(
    calls.some((c) => c.kind === "pantry" && c.status === "printed"),
    false,
  );
});

test("durable receipts deduplicate by request UUID rather than a reused display number", () => {
  const context = vm.createContext({
    getOrderNumber: () => "SAME-NUMBER",
    printedIds: new Set(),
    printedOrderNumbers: new Set(["SAME-NUMBER"]),
    printingOrderNumbers: new Set(),
  });
  vm.runInContext(
    source.slice(
      source.indexOf("function claimOrderForPrinting("),
      source.indexOf("function releaseOrderPrintClaim("),
    ),
    context,
  );
  assert.equal(
    context.claimOrderForPrinting({ id: "new-id" }, { byId: true }),
    "receipt:new-id",
  );
  context.printedIds.add("old-id");
  assert.equal(
    context.claimOrderForPrinting({ id: "old-id" }, { byId: true }),
    null,
  );
});

test("API polling never overlaps while a print is running", async () => {
  let finish;
  let polls = 0;
  let interval;
  const waiting = new Promise((resolve) => {
    finish = resolve;
  });
  const context = vm.createContext({
    console: { log() {}, error() {} },
    API_BASE_URL: "test",
    POLL_MS: 2000,
    pollApiOnce: async () => {
      polls++;
      await waiting;
    },
    setInterval: (fn) => {
      interval = fn;
      return 1;
    },
  });
  vm.runInContext(
    source.slice(
      source.indexOf("function startApiPolling()"),
      source.indexOf("function receiptEnding("),
    ),
    context,
  );
  context.startApiPolling();
  await interval();
  assert.equal(polls, 1);
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  await interval();
  assert.equal(polls, 2);
});
