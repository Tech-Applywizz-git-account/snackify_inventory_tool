# Daily meal image report implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Provide independently filtered daily employee attendance data and a backend-generated PNG, plus a Back button.

**Architecture:** A pure daily classifier feeds JSON and PNG endpoints. A dedicated React block manages independent filters and authenticated downloads. Existing range PDF behavior remains intact.

**Tech Stack:** Express, Supabase, Node test runner, React, resvg-js with bundled Noto Sans font.

**Spec:** docs/superpowers/specs/2026-11-19-daily-meal-image-report-design.md

## Global constraints

- Single meal date and Day/Night shift; Asia/Kolkata dates.
- Skip excluded from booked and meal-type totals; show five independent lists.
- Current active employee roster and current shift; exclude guest pool and guest records.
- Backend generates PNG; no new database tables.
- Preserve existing PDF behavior and user's frontend lockfile changes.

## Review focus

- Zero scans must retain bookings and clearly describe missing check-ins.
- Duplicate names must remain separate people, identified by employee code.
- Late responses must not overwrite newly selected date/shift.
- Long names and uneven list lengths must not clip names or totals.
- Direct-entry Back navigation must stay inside the app.

### Task 1: Daily report data and routes

**Files:** backend/src/lib/dailyMealReport.js; backend/src/lib/guestProfiles.js; backend/src/routes/dailyMealReport.js; backend/src/routes/admin.js; backend/src/routes/guestMeal.js; backend/tests/dailyMealReport.test.js; backend/tests/dailyMealReportRoute.test.js.

**Interfaces:** buildDailyMealReport({date, shift, profiles, preferences, bookings, checkins, now}) returns metadata/counts/lists/meal_totals. createDailyMealReportRouter({supabase, now, renderImage}) provides relative / and /image endpoints under the existing leadership-only admin router.

- [x] Write and run failing tests for classifications, zero scans, shift/role/guest filtering, meal totals, duplicates and invalid records.
- [x] Implement classifier, shared guest pool and paginated loader with deterministic ordering.
- [x] Write and run failing HTTP tests for validation, access, errors and PNG headers.
- [x] Implement shared loader and both endpoints; run classifier and route tests.

### Task 2: PNG rendering

**Files:** backend/src/lib/dailyMealReportImage.js; backend/src/assets/fonts; backend/tests/dailyMealReportImage.test.js; backend/package.json and lockfile.

**Interfaces:** renderDailyMealReportImage(report) returns a PNG Buffer; dailyMealReportSvg(report) exposes layout for content assertions.

- [x] Write and run failing tests for PNG signature/dimensions, escaped names, footer meal totals and overflow limits.
- [x] Add resvg-js and bundle licensed Noto Sans font; produce five-column SVG with wrapping, top counts, bottom totals and explanatory notes.
- [x] Render SVG to PNG, cap height at 16000 pixels and pixels at 32000000, return explicit overflow error.
- [x] Run renderer tests and inspect actual PNG fixture.

### Task 3: Independent report UI and navigation

**Files:** frontend/src/components/DailyMealReport.jsx; frontend/src/lib/api.js; frontend/src/pages/MealAttendanceReport.jsx; frontend/tests/daily-meal-report.spec.js.

**Interfaces:** api.dailyMealReport(date, shift, options) returns JSON; api.dailyMealReportImage(date, shift) returns Blob using shared authenticated request handling. Component owns independent date, shift, refresh/loading/error state.

- [x] Write browser tests for date/shift independence, stale-response handling, download and direct-entry Back fallback.
- [x] Extend shared request helper with optional Blob response; add dedicated report component with counts, lists, choice footers, notes and download.
- [x] Add Back button using router entry index to previous in-app entry, otherwise /admin; mount report block before PDF filters.
- [x] Run browser tests and frontend build.

### Task 4: Final verification and review

- [x] Run full backend tests, targeted formatting checks, frontend build and browser tests.
- [x] Review diff independently, fix material findings, repeat affected checks.
- [x] Record results and limitations; leave changes uncommitted for user review.

## Execution ledger

Ruling: execute in current checkout using native inline workflow; repeated proceed authorizes implementation without another plan approval prompt. Avoid git operations against user's existing changes. PNG rendering reads current records per request, not a persisted snapshot.


Task 1: complete — classifier and routes implemented; Skip/no-response separation, zero scans, shift/role/guest filtering, stable pagination, errors and authentication verified.
Task 2: complete — backend PNG generation, licensed bundled font, long-name wrapping and explicit overflow errors verified; actual fixture image visually inspected.
Task 3: complete — independent daily block, authenticated Blob download, refresh/errors and Back fallback verified; browser tests 3/3 passing, including mobile scroll containment and stale response protection.
Task 4: complete — independent reviewer found no material issues. New source files pass targeted Biome checks; frontend production build passes; git diff --check passes. Changes remain uncommitted.

Validation: 9/9 targeted backend tests pass. Full backend suite: 222 passed, 7 failed (229 total); all seven failures also appeared before feature changes. Four additional baseline socket failures disappear when run with local network access. Existing failing tests:
- admin.test.js: preserves the existing endpoint while using fixed-password vendor onboarding
- admin.test.js: uses the shared vendor confirmation workflow for vendor invites
- admin.test.js: creates an unconfirmed vendor with the selected password and puts confirmation first in email
- admin.test.js: explains when the database vendor-account limit has been reached
- admin.test.js: returns a specific configuration hint when onboarding email delivery fails
- admin.test.js: falls back to localhost when APP_PUBLIC_URL is missing
- auth.test.js: returns 403 for non-company domain

Limitations: current active roster and shift assignments apply to past dates; employee-only scope excludes guest profiles/bookings. No production deployment or live database modification performed. Browser tests use the real report page and API client with fixture HTTP responses, not live employee data. Browser harness corrections were needed for Vite React refresh and module identity before browser assertions could execute.


## Daily PDF follow-up execution

- [x] Added PDFKit backend dependency, actual-text portrait renderer and /pdf endpoint.
- [x] Added summary with five counts and per-choice booked/served/not-served totals, followed by five paginated lists with per-group footers.
- [x] Added primary Download daily PDF action and retained secondary PNG; authenticated Blob helper validates MIME type.
- [x] Renderer and route regression tests: 3 new tests; confirmed missing-feature failures before implementation.
- [x] Browser regression: authenticated daily PDF filename, MIME failure and retained PNG behavior; existing tab/mobile tests pass (5 total).
- [x] Rendered and visually inspected summary, zero-scan summary, long-name first list page, continuation and final Skip page; pypdf extracted names including final employee from 24-page sample.
- [x] Full backend suite: 225 pass, same 7 pre-existing onboarding/auth failures (232 total). Frontend build passes.

Ruling: preserve the user's existing Daily image report tab name, clarify its hint as PDF or PNG, and offer the PDF as the primary action. Existing PNG remains a full report rather than changing its content unexpectedly.
Ruling: fixed PDF footer pagination discovered by renderer tests by temporarily allowing footer text below the body margin; no blank pages or clipped footers remain.


Final PDF verification after font review: 13/13 daily backend tests and 5/5 browser tests pass; full suite 226 pass / 7 existing failures (233 total). Fallback fonts added for Telugu, Devanagari and CJK; glyph coverage is checked per grapheme and unsupported characters yield explicit errors. PDF marked spans preserve original logical text through Indic shaping. Visually checked final mixed-script PDF and verified all original names in ActualText. Independent reviewer confirmed original font finding resolved with no material issues remaining. All fonts include source/license notes. UI build remains passing; no deployment or live Teams/mobile-device test performed.
