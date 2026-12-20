# Count and Activity modal stage review — 9 December 2026

Read-only screenshot review using synthetic service states. These captures do not change the January preview or production. Draft review/publication and email failure/retry states are covered by separate browser scenarios.

| Stage | Desktop Count | Desktop Activity | Phone Count | Phone Activity |
|---|---|---|---|---|
| Awaiting response | [Open](assets/daily-modal-stages/stage-count-awaiting-not_started-pending-1440.png) | [Open](assets/daily-modal-stages/stage-activity-awaiting-not_started-pending-1440.png) | [Open](assets/daily-modal-stages/stage-count-awaiting-not_started-pending-390.png) | [Open](assets/daily-modal-stages/stage-activity-awaiting-not_started-pending-390.png) |
| Response overdue | [Open](assets/daily-modal-stages/stage-count-overdue-not_started-pending-1440.png) | [Open](assets/daily-modal-stages/stage-activity-overdue-not_started-pending-1440.png) | [Open](assets/daily-modal-stages/stage-count-overdue-not_started-pending-390.png) | [Open](assets/daily-modal-stages/stage-activity-overdue-not_started-pending-390.png) |
| Rejected | [Open](assets/daily-modal-stages/stage-count-rejected-not_started-pending-1440.png) | [Open](assets/daily-modal-stages/stage-activity-rejected-not_started-pending-1440.png) | [Open](assets/daily-modal-stages/stage-count-rejected-not_started-pending-390.png) | [Open](assets/daily-modal-stages/stage-activity-rejected-not_started-pending-390.png) |
| Accepted | [Open](assets/daily-modal-stages/stage-count-accepted-not_started-pending-1440.png) | [Open](assets/daily-modal-stages/stage-activity-accepted-not_started-pending-1440.png) | [Open](assets/daily-modal-stages/stage-count-accepted-not_started-pending-390.png) | [Open](assets/daily-modal-stages/stage-activity-accepted-not_started-pending-390.png) |
| Preparing | [Open](assets/daily-modal-stages/stage-count-accepted-preparing-pending-1440.png) | [Open](assets/daily-modal-stages/stage-activity-accepted-preparing-pending-1440.png) | [Open](assets/daily-modal-stages/stage-count-accepted-preparing-pending-390.png) | [Open](assets/daily-modal-stages/stage-activity-accepted-preparing-pending-390.png) |
| Dispatched | [Open](assets/daily-modal-stages/stage-count-accepted-dispatched-pending-1440.png) | [Open](assets/daily-modal-stages/stage-activity-accepted-dispatched-pending-1440.png) | [Open](assets/daily-modal-stages/stage-count-accepted-dispatched-pending-390.png) | [Open](assets/daily-modal-stages/stage-activity-accepted-dispatched-pending-390.png) |
| Delivered | [Open](assets/daily-modal-stages/stage-count-accepted-dispatched-delivered-1440.png) | [Open](assets/daily-modal-stages/stage-activity-accepted-dispatched-delivered-1440.png) | [Open](assets/daily-modal-stages/stage-count-accepted-dispatched-delivered-390.png) | [Open](assets/daily-modal-stages/stage-activity-accepted-dispatched-delivered-390.png) |
| Not delivered | [Open](assets/daily-modal-stages/stage-count-accepted-dispatched-not_delivered-1440.png) | [Open](assets/daily-modal-stages/stage-activity-accepted-dispatched-not_delivered-1440.png) | [Open](assets/daily-modal-stages/stage-count-accepted-dispatched-not_delivered-390.png) | [Open](assets/daily-modal-stages/stage-activity-accepted-dispatched-not_delivered-390.png) |

## What changed

- Count: separate release/deadline facts, aligned numeric columns, Total terminology and a grouped publication reason/action area. Existing publication/version/financial restrictions are unchanged.
- Activity: vendor/preparation/office-delivery summary cards, compact timeline and truthful empty-history messages. Overdue response uses the backend daily status, not a new client-side clock rule. Not-delivered earnings-hold messaging remains intact.
- Multi-day rows: top-aligned identity/status/actions and compact two-column category quantities on desktop, stacked on phones. [February range example](assets/daily-cards-modal/range-alignment-1440.png).

## Verification

11 daily browser scenarios and final frontend build passed. The stage test reviewed eight published states in Count and Activity at 1440/390px, including horizontal-overflow checks; a separate real-fixture scenario verifies draft loading and publication controls. Representative screenshots were visually inspected. Existing bundle-size/Browserslist warnings remain.

No backend/DB/scheduler or automatic-publication policy changes. No production/device/Supabase acceptance testing. The previously documented wider-suite sign-out request-count finding remains unresolved and was not reclassified by these focused checks.
