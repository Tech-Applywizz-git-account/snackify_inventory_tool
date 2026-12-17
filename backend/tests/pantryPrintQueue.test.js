import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { createPantryPrintQueue } from "../src/lib/pantryPrintQueue.js";

async function fixture() {
  const db = new PGlite();
  await db.exec(`CREATE TABLE requests (id uuid PRIMARY KEY, user_order_number text, status text,
    live_status text, created_at timestamptz, token_usage_id uuid, print_status text, printed_at timestamptz);
    CREATE TABLE token_usage (id uuid PRIMARY KEY, tokens_delta integer, print_status text,
    printed_at timestamptz, print_error text);
    INSERT INTO requests VALUES
    ('00000000-0000-0000-0000-000000000001','OLD','pending','placed',now()-interval '1 day',null,null,null),
    ('00000000-0000-0000-0000-000000000002','NEW','done','delivered',now()+interval '1 second',
      '00000000-0000-0000-0000-000000000010',null,null),
    ('00000000-0000-0000-0000-000000000003','CANCELLED','cancelled','cancelled',now()+interval '1 second',null,null,null),
    ('00000000-0000-0000-0000-000000000004','WAIT','confirming','confirming',now()+interval '1 second',null,null,null);
    INSERT INTO token_usage VALUES ('00000000-0000-0000-0000-000000000010',-10,'none',null,null);`);
  await db.exec(
    fs.readFileSync(
      new URL(
        "../migrations/20261217_pantry_print_delivery.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  return {
    db,
    queue: createPantryPrintQueue((sql, args) => db.query(sql, args)),
  };
}
const id = "00000000-0000-0000-0000-000000000002";

test("only new confirmed orders qualify; delivered orders and unqueued token receipts are retained", async () => {
  const { db, queue } = await fixture();
  try {
    const jobs = await queue.pending();
    assert.deepEqual(
      jobs.map((j) => j.id),
      [id],
    );
    assert.equal(
      jobs[0].order.token_usage_id,
      "00000000-0000-0000-0000-000000000010",
    );
    await db.exec(
      "UPDATE requests SET created_at=now()-interval '3 days' WHERE user_order_number='NEW'; UPDATE pantry_print_rollout SET starts_at=now()-interval '4 days'",
    );
    assert.ok(
      (await queue.pending()).some((j) => j.id === id),
      "no rolling age/day expiration",
    );
  } finally {
    await db.close();
  }
});
test("failed receipts retry after backoff and successful receipts leave the queue", async () => {
  const { db, queue } = await fixture();
  try {
    const claim = await queue.claim(id);
    assert.ok(claim.claimed);
    assert.equal((await queue.pending()).length, 0);
    await queue.ack(id, claim.lease_token, "failed", "offline");
    assert.equal((await queue.pending()).length, 0, "backoff is enforced");
    await db.exec(
      "UPDATE pantry_print_deliveries SET retry_at=now()-interval '1 second'",
    );
    assert.equal((await queue.pending()).length, 1);
    const retry = await queue.claim(id);
    assert.ok(retry.claimed);
    await queue.ack(id, retry.lease_token, "printed");
    assert.equal((await queue.pending()).length, 0);
    assert.equal(
      (await db.query("SELECT print_status FROM token_usage")).rows[0]
        .print_status,
      "printed",
    );
  } finally {
    await db.close();
  }
});
test("expired leases recover, stale acknowledgements cannot overwrite a new owner", async () => {
  const { db, queue } = await fixture();
  try {
    const first = await queue.claim(id);
    assert.ok(first.claimed);
    assert.equal((await queue.claim(id)).claimed, false);
    await db.exec(
      "UPDATE pantry_print_deliveries SET lease_until=now()-interval '1 second'",
    );
    assert.equal((await queue.pending()).length, 1);
    const second = await queue.claim(id);
    assert.ok(second.claimed);
    assert.notEqual(first.lease_token, second.lease_token);
    assert.equal(await queue.ack(id, first.lease_token, "printed"), false);
    assert.equal(await queue.ack(id, second.lease_token, "printed"), true);
  } finally {
    await db.close();
  }
});
test("old and cancelled orders cannot be claimed, and rerunning migration preserves cutoff", async () => {
  const { db, queue } = await fixture();
  try {
    const before = (
      await db.query("SELECT starts_at FROM pantry_print_rollout")
    ).rows[0].starts_at;
    await db.exec(
      fs.readFileSync(
        new URL(
          "../migrations/20261217_pantry_print_delivery.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    assert.deepEqual(
      (await db.query("SELECT starts_at FROM pantry_print_rollout")).rows[0]
        .starts_at,
      before,
    );
    for (const suffix of ["001", "003", "004"])
      assert.equal(
        (await queue.claim("00000000-0000-0000-0000-000000000" + suffix))
          .claimed,
        false,
      );
  } finally {
    await db.close();
  }
});
