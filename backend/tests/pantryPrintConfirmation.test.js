import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync(
  new URL("../src/routes/requests.js", import.meta.url),
  "utf8",
);
test("automatic confirmation queues the token receipt for day and night orders", async () => {
  for (const morning of [true, false]) {
    const queued = [];
    const order = {
      id: "request-1",
      token_usage_id: "token-1",
      submitted_by: "user-1",
    };
    const chain = {
      select() {
        return this;
      },
      eq() {
        return this;
      },
      lt: async () => ({ data: [order] }),
      update() {
        return this;
      },
      single: async () => ({ data: order }),
    };
    const context = vm.createContext({
      Date,
      console,
      supabaseAdmin: { from: () => chain },
      isMorningShift: () => morning,
      queuePrint: async (id) => queued.push(id),
      postOrderToTeams: async () => {},
      sendPushToUsers: async () => {},
    });
    chain.in = () => Promise.resolve({ data: [] });
    vm.runInContext(
      source.slice(
        source.indexOf("async function autoConfirmExpiredOrders()"),
        source.indexOf("// Map well-known cafeteria items"),
      ),
      context,
    );
    await context.autoConfirmExpiredOrders();
    assert.deepEqual(queued, ["token-1"]);
  }
});

test("repeated confirmation queues active orders but never cancelled/completed orders", async () => {
  for (const [status, live_status, expected] of [
    ["pending", "placed", 1],
    ["in_progress", "preparing", 1],
    ["done", "Recorded", 1],
    ["cancelled", "cancelled", 0],
    ["done", "delivered", 0],
  ]) {
    const queued = [];
    let handler;
    const order = {
      id: "request-1",
      submitted_by: "user-1",
      token_usage_id: "token-1",
      status,
      live_status,
    };
    const context = vm.createContext({
      router: {
        post: (_, callback) => {
          handler = callback;
        },
      },
      fetchRequestById: async () => ({ data: order }),
      queuePrint: async (id) => queued.push(id),
    });
    const start = source.indexOf("router.post('/:id/confirm'");
    const end = source.indexOf("router.get('/',", start);
    vm.runInContext(source.slice(start, end), context);
    await handler(
      { params: { id: order.id }, user: { id: "user-1" } },
      { json() {} },
      (error) => {
        throw error;
      },
    );
    assert.equal(queued.length, expected, `${status}/${live_status}`);
  }
});

test("queuePrint surfaces database errors instead of silently losing receipts", async () => {
  const tokens = fs.readFileSync(
    new URL("../src/lib/tokens.js", import.meta.url),
    "utf8",
  );
  const failure = new Error("Database unavailable");
  const chain = {
    update() {
      return this;
    },
    eq() {
      return this;
    },
    in: async () => ({ error: failure }),
  };
  const context = vm.createContext({ supabaseAdmin: { from: () => chain } });
  const start = tokens.indexOf("export async function queuePrint(");
  const end = tokens.indexOf("export async function walletForUser", start);
  vm.runInContext(tokens.slice(start, end).replace("export ", ""), context);
  await assert.rejects(context.queuePrint("token-1"), /Database unavailable/);
});

test("pending API uses the durable queue without returning historical legacy pantry arrays", async () => {
  const routeSource = fs.readFileSync(
    new URL("../src/routes/printAgent.js", import.meta.url),
    "utf8",
  );
  let handler;
  let response;
  const chain = {
    then(resolve) {
      return Promise.resolve({ data: [] }).then(resolve);
    },
  };
  for (const method of ["select", "in", "gte", "or", "order", "limit"])
    chain[method] = () => chain;
  const context = vm.createContext({
    router: {
      get: (_, callback) => {
        handler = callback;
      },
    },
    pantryPrintQueue: { pending: async () => [{ id: "new-job" }] },
    supabaseAdmin: {
      from: (table) => {
        assert.equal(table, "meal_print_jobs");
        return chain;
      },
    },
    istTodayDateString: () => "2026-12-17",
    Date,
  });
  const start = routeSource.indexOf("router.get('/pending'");
  const end = routeSource.indexOf("\n});", start) + 4;
  vm.runInContext(routeSource.slice(start, end), context);
  await handler(
    {},
    {
      json: (value) => {
        response = value;
      },
    },
    (error) => {
      throw error;
    },
  );
  assert.equal(response.pantry_jobs[0].id, "new-job");
  assert.equal(response.requests.length, 0);
  assert.equal(response.token_usage.length, 0);
});
