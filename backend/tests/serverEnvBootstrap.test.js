import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('server loads dotenv before imports initialise the shared Supabase client', () => {
  const dir = mkdtempSync(join(tmpdir(), 'snackify-bootstrap-'));
  try {
    const file = join(dir, '.env');
    writeFileSync(
      file,
      [
        'SUPABASE_URL=http://127.0.0.1:1',
        'SUPABASE_SERVICE_ROLE_KEY=fixture-only',
        'SUPABASE_ANON_KEY=fixture-only',
        'OTP_HASH_SECRET=test-only-otp-hash-secret-32-chars',
        'JWT_SECRET=test-only-snackify-jwt-secret-32-chars',
        'CRON_SECRET=test-only-cron-secret-not-for-production',
        'BILL_WEBHOOK_KEY=test-only-bill-webhook-key-32chars',
        'TELEGRAM_WEBHOOK_KEY=test-only-telegram-webhook-key!!',
        'GUEST_LOGIN_SECRET=test-only-guest-login-secret-32chars!',
        'GUEST_MEAL_ACCEPT_SECRET=test-only-guest-meal-accept-secret!',
        '',
      ].join('\n')
    );
    const env = {
      ...process.env,
      NODE_ENV: 'production',
      PORT: '0',
      DOTENV_CONFIG_PATH: file,
      VENDOR_PLATFORM_ENABLED: 'false',
    };
    delete env.SUPABASE_URL;
    delete env.SUPABASE_SERVICE_ROLE_KEY;
    delete env.SUPABASE_ANON_KEY;
    delete env.OTP_HASH_SECRET;
    delete env.JWT_SECRET;
    delete env.CRON_SECRET;
    delete env.BILL_WEBHOOK_KEY;
    delete env.TELEGRAM_WEBHOOK_KEY;
    delete env.GUEST_LOGIN_SECRET;
    delete env.GUEST_MEAL_ACCEPT_SECRET;
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `await import('./src/server.js');const{ supabaseAdmin }=await import('./src/lib/supabase.js');console.log('BOOTSTRAP_URL='+(supabaseAdmin.supabaseUrl??process.env.SUPABASE_URL));process.exit(0);`,
      ],
      { cwd: new URL('..', import.meta.url), env, encoding: 'utf8', timeout: 15000 }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /BOOTSTRAP_URL=http:\/\/127\.0\.0\.1:1/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
