import { randomUUID } from "node:crypto";

// The persistent migration-time boundary excludes historical receipts. There is
// intentionally no rolling age/day cutoff for jobs admitted after this boundary.
const eligible = `r.created_at >= (SELECT starts_at FROM pantry_print_rollout WHERE singleton)
  AND r.status IN ('pending', 'in_progress', 'done')
  AND COALESCE(r.live_status, '') <> 'cancelled'`;

export function createPantryPrintQueue(query) {
  return {
    async pending() {
      const { rows } = await query(`
        SELECT r.id, to_jsonb(r) AS "order", t.tokens_delta
        FROM requests r
        LEFT JOIN token_usage t ON t.id = r.token_usage_id
        LEFT JOIN pantry_print_deliveries d ON d.request_id = r.id
        WHERE ${eligible}
          AND (d.request_id IS NULL OR
            (d.status = 'failed' AND d.retry_at <= now()) OR
            (d.status = 'printing' AND d.lease_until <= now()))
        ORDER BY r.created_at, r.id LIMIT 20`);
      return rows;
    },
    async claim(id) {
      const lease = randomUUID();
      const { rows } = await query(
        `
        INSERT INTO pantry_print_deliveries(request_id,status,lease_token,lease_until)
        SELECT r.id, 'printing', $2, now() + interval '5 minutes'
        FROM requests r WHERE r.id = $1 AND ${eligible}
        ON CONFLICT(request_id) DO UPDATE SET
          status = 'printing', lease_token = EXCLUDED.lease_token,
          lease_until = EXCLUDED.lease_until, attempts = pantry_print_deliveries.attempts + 1,
          error = NULL
        WHERE (pantry_print_deliveries.status = 'failed' AND pantry_print_deliveries.retry_at <= now())
           OR (pantry_print_deliveries.status = 'printing' AND pantry_print_deliveries.lease_until <= now())
        RETURNING lease_token`,
        [id, lease],
      );
      return { claimed: rows.length > 0, lease_token: rows[0]?.lease_token };
    },
    async ack(id, lease, status, error = null) {
      if (!["printed", "failed"].includes(status))
        throw new Error("Invalid pantry print status");
      // One SQL statement commits delivery status and the linked UI statuses.
      // An old lease can never overwrite a newer worker's result.
      const { rows } = await query(
        `
        WITH delivery AS (
          UPDATE pantry_print_deliveries SET status = $3, error = $4,
            printed_at = CASE WHEN $3 = 'printed' THEN now() ELSE NULL END,
            retry_at = now() + interval '15 seconds' * LEAST(attempts, 20)
          WHERE request_id = $1 AND lease_token = $2 AND status = 'printing'
          RETURNING request_id
        ), request_update AS (
          UPDATE requests r SET print_status = $3,
            printed_at = CASE WHEN $3 = 'printed' THEN now() ELSE NULL END
          FROM delivery d WHERE r.id = d.request_id RETURNING r.token_usage_id
        ), token_update AS (
          UPDATE token_usage t SET print_status = $3,
            printed_at = CASE WHEN $3 = 'printed' THEN now() ELSE NULL END,
            print_error = $4
          FROM request_update r WHERE t.id = r.token_usage_id RETURNING t.id
        )
        SELECT request_id FROM delivery`,
        [id, lease, status, error ? String(error).slice(0, 1000) : null],
      );
      return rows.length > 0;
    },
  };
}
