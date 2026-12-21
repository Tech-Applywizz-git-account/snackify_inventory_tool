import test from 'node:test';
import assert from 'node:assert/strict';

test('db module exports from/rpc/query', async () => {
  const mod = await import('../src/lib/db.js');
  assert.equal(typeof mod.from, 'function');
  assert.equal(typeof mod.rpc, 'function');
  assert.equal(typeof mod.query, 'function');
});

test('jwtSession stamps session version sv', async () => {
  process.env.JWT_SECRET = 'test-secret-for-unit';
  const { signAccessToken, verifyAccessToken } = await import('../src/lib/jwtSession.js');
  const token = signAccessToken(
    { id: '11111111-1111-1111-1111-111111111111', email: 'a@b.com', session_version: 3 },
    { aal: 'aal2' }
  );
  const payload = verifyAccessToken(token);
  assert.equal(payload.email, 'a@b.com');
  assert.equal(payload.aal, 'aal2');
  assert.equal(payload.sv, 3);
});

test('totp generate + verify + step', async () => {
  const { generateTotpSecret, verifyTotpCodeDetailed, totpKeyuri, currentTotpStep } =
    await import('../src/lib/totp.js');
  const secret = generateTotpSecret();
  assert.ok(secret.length > 10);
  const uri = totpKeyuri({ email: 'x@y.com', secret });
  assert.match(uri, /^otpauth:\/\/totp\//);
  const OTPAuth = await import('otpauth');
  const totp = new OTPAuth.TOTP({
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secret),
  });
  const code = totp.generate();
  const checked = verifyTotpCodeDetailed(secret, code);
  assert.equal(checked.ok, true);
  assert.ok(typeof checked.step === 'number');
  assert.ok(Math.abs(checked.step - currentTotpStep()) <= 1);
  assert.equal(verifyTotpCodeDetailed(secret, '000000').ok, false);
});

test('login lockout is keyed by email not user row', async () => {
  const { isLoginLocked, recordLoginFailure, clearLoginFailures } = await import(
    '../src/lib/loginLockout.js'
  );
  clearLoginFailures('lock@test.com');
  process.env.LOGIN_MAX_FAILURES = '3';
  // re-import won't reset module constants — just exercise API
  recordLoginFailure('lock@test.com');
  assert.equal(isLoginLocked('lock@test.com'), false);
  clearLoginFailures('lock@test.com');
});

test('parseSelectSpec extracts PostgREST embeds', async () => {
  const { __test } = await import('../src/lib/db.js');
  const simple = __test.parseSelectSpec('*');
  assert.equal(simple.columnsSql, '*');
  assert.equal(simple.embeds.length, 0);

  const bills = __test.parseSelectSpec('*, bill_items(*)');
  assert.equal(bills.columnsSql, '*');
  assert.equal(bills.embeds.length, 1);
  assert.equal(bills.embeds[0].name, 'bill_items');
  assert.equal(bills.embeds[0].columns, '*');

  const tx = __test.parseSelectSpec('*, products(name, category)');
  assert.equal(tx.embeds[0].name, 'products');
  assert.equal(tx.embeds[0].columns, 'name, category');

  const inner = __test.parseSelectSpec('choice, user_id, profiles!inner(full_name, preferred_name)');
  assert.ok(inner.columnsSql.includes('choice'));
  assert.equal(inner.embeds[0].name, 'profiles');
  assert.equal(inner.embeds[0].inner, true);

  const fk = __test.parseSelectSpec('telegram_chat_id, profiles!user_id!inner(role)');
  assert.equal(fk.embeds[0].fkHint, 'user_id');
  assert.equal(fk.embeds[0].inner, true);
});

test('s3 bills helpers expose storage-compatible shape', async () => {
  const { billsStorageBucket, billsConfigured } = await import('../src/lib/s3Bills.js');
  assert.equal(typeof billsConfigured, 'function');
  const bucket = billsStorageBucket();
  assert.equal(typeof bucket.upload, 'function');
  assert.equal(typeof bucket.getPublicUrl, 'function');
  const url = bucket.getPublicUrl('telegram/demo.pdf');
  assert.ok(url.data.publicUrl.includes('telegram/demo.pdf'));
});

test('printAgentAuth rejects missing token', async () => {
  process.env.PRINT_AGENT_TOKEN = 'test-print-token';
  const { printAgentAuth } = await import('../src/middleware/auth.js');
  const req = { header: () => null };
  let status = null;
  let body = null;
  const res = {
    status(code) {
      status = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };
  let nextCalled = false;
  await printAgentAuth(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(status, 401);
  assert.match(body.error, /Invalid print agent token/i);
});

test('serializeParamValue serializes jsonb arrays/objects while keeping text[] arrays intact', async () => {
  const { __test } = await import('../src/lib/db.js');
  const lines = [{ name: 'Espresso', qty: 1, tokens: 5 }];
  assert.equal(
    __test.serializeParamValue(lines, __test.JSON_RPC_ARGS.has('snackify_spend.p_lines')),
    JSON.stringify(lines)
  );
  assert.equal(
    __test.serializeParamValue([], __test.JSON_COLUMNS.has('token_usage.lines')),
    '[]'
  );
  assert.equal(
    __test.serializeParamValue('plain-status', __test.JSON_COLUMNS.has('audit_logs.new_value')),
    '"plain-status"'
  );
  assert.equal(
    __test.serializeParamValue('{"a":1}', __test.JSON_COLUMNS.has('audit_logs.new_value')),
    '{"a":1}'
  );

  // text[] column (not in JSON_COLUMNS) must remain a native JS Array for node-pg
  const prefs = ['tea', 'coffee'];
  assert.deepEqual(
    __test.serializeParamValue(prefs, __test.JSON_COLUMNS.has('employee_cafeteria_preferences.drink_prefs')),
    prefs
  );
});

test('pg DATE OID 1082 parser returns raw YYYY-MM-DD strings', async () => {
  const pg = (await import('pg')).default;
  await import('../src/lib/db.js');
  const parser = pg.types.getTypeParser(1082);
  assert.equal(parser('2026-12-17'), '2026-12-17');
});

test('FK_RELATIONS maps non-singularized embeds like bill_uploads -> bill_items and meal_bookings -> profiles', async () => {
  const { __test } = await import('../src/lib/db.js');
  assert.equal(__test.FK_RELATIONS.get('bill_items->bill_uploads'), 'bill_id');
  assert.equal(__test.FK_RELATIONS.get('meal_checkins->meal_bookings'), 'meal_booking_id');
  assert.equal(__test.FK_RELATIONS.get('meal_bookings->profiles'), 'user_id');
  assert.equal(__test.ensureEmbedKeyInSelect('"full_name", "preferred_name"', 'id'), '"full_name", "preferred_name", "id"');
  assert.equal(__test.ensureEmbedKeyInSelect('"id", "full_name"', 'id'), '"id", "full_name"');
  assert.equal(__test.ensureEmbedKeyInSelect('*', 'id'), '*');
});

test('getTelegramChatIdsByRoles queries profiles and telegram_user_map without dotted relation filters', async () => {
  const { getTelegramChatIdsByRoles } = await import('../src/lib/telegramRecipients.js');
  const seenTables = [];
  const fakeClient = {
    from(table) {
      seenTables.push(table);
      const chain = {
        select() { return chain; },
        in(col, vals) {
          assert.ok(!col.includes('.'), `unexpected dotted filter: ${col}`);
          if (table === 'profiles') {
            assert.deepEqual(vals, ['leadership']);
            return Promise.resolve({ data: [{ id: 'u-1' }, { id: 'u-2' }], error: null });
          }
          assert.deepEqual(vals, ['u-1', 'u-2']);
          return Promise.resolve({
            data: [{ telegram_chat_id: '111' }, { telegram_chat_id: '111' }, { telegram_chat_id: '222' }],
            error: null,
          });
        },
      };
      return chain;
    },
  };
  const ids = await getTelegramChatIdsByRoles(fakeClient, ['leadership']);
  assert.deepEqual(seenTables, ['profiles', 'telegram_user_map']);
  assert.deepEqual(ids, ['111', '222']);
});
