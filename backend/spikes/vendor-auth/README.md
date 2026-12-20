# Isolated vendor auth spike

Not product implementation; no normal application import or package-script integration.

Run from repository root:

```
node --test --test-reporter=spec backend/spikes/vendor-auth/*.test.mjs
```

These are characterization/SDK transport/in-memory SQL checks. Passing `GAP` tests expose missing controls; they do not mean the intended security behavior passes. See `docs/vendor-platform-auth-spike.md` for results and limitations.

`provider-probe.mjs` is a deferred local-only capability probe, not currently authorized to run against a provider. It never reads the app's env files, refuses remote URLs/redirects, and requires explicit SPIKE_SUPABASE_URL, SPIKE_ANON_KEY, SPIKE_SERVICE_ROLE_KEY and SPIKE_CONFIRM_LOCAL_TEST=disposable-no-external-notifications. A future operator must first verify the local project is disposable, SMS/SMTP external delivery and webhooks are absent, and the fictional phone identifier is unused. Cleanup deletes only the test user created by that invocation; process termination can interrupt cleanup, so do not use valuable state. Its failed expectations may reveal native-provider limitations; do not alter application behavior to force this probe green.
