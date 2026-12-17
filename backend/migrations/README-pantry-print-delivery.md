# Deploy durable pantry receipt delivery

Deploy the backend and office agent together. No dependency changes or npm install are needed for this update. This queue prints pantry orders created after the migration's persisted cutoff, including those fulfilled while the printer was offline. It never imports older pantry orders, including MDZIA039. Meal printing is unchanged.

1. Stop all old office print agents (`pm2 stop snackify-print-agent`, and any older printer processes). Keep them stopped through the cutover.
2. Back up/preserve the office agent's `.env` and `printed.json`. Do not delete print history.
3. Apply `20261217_pantry_print_delivery.sql` to the AWS application's RDS database immediately before activating this backend. It records the cutoff once, using the database clock. Rerunning the SQL preserves that original cutoff. Do not change `starts_at` later.
4. Deploy the updated backend, including `src/lib/pantryPrintQueue.js` and the changed request, token and print API files. The existing API URL and PRINT_AGENT_TOKEN remain unchanged.
5. Replace the office PC's `print-agent/index.js` with the updated version. Keep sibling `office-print-gateway` and existing configuration in place.
6. Restart only the updated agent: `pm2 restart snackify-print-agent --update-env`. Do not restart an old gateway in parallel. Older agents do not understand the new `pantry_jobs` payload.
7. Place a NEW confirmed pantry order and confirm the physical receipt. Then test a NEW order with the printer switched off: leave the agent running, switch the printer on again, and confirm recovery. Failure retries back off from 15 seconds to 5 minutes. Abandoned leases become available after 5 minutes. Test gateway restart as well, preserving `printed.json`.

The new queue has no 12-hour or same-day expiry. Confirmed orders remain eligible even after fulfilment; cancelled and unconfirmed orders do not print. Its UUID-based local print history suppresses reprinting when a successful send's acknowledgement was lost. Lease tokens reject acknowledgements from stale workers. At most one poll runs at a time, and each HTTP request times out after 15 seconds.

Network send success does not confirm paper output. A process crash between physical printing and saving local history can still cause a duplicate on recovery; raw ESC/POS cannot provide exactly-once physical output. Keep the PC awake, retain print history, and monitor printer paper/error indicators.

Do not roll the backend back while keeping the new queue enabled without a deliberate print-state reconciliation: older endpoints have different eligibility/retry rules. This migration and the code change have no automatic history backfill, no mass print-status reset, and do not modify existing records merely by being deployed.
