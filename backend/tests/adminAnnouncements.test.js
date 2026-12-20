import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAdminAnnouncementsRouter } from '../src/routes/adminAnnouncements.js';

const draft = { subject: 'Facilities update', body: 'The pantry opens at nine.' };

function fixture() {
  const profiles = [
    { active: true, role: 'staff', email: 'staff@example.test' },
    { active: true, role: 'leadership', email: 'admin@example.test' },
    { active: true, role: 'staff', email: 'STAFF@example.test' },
    { active: true, role: 'vendor', email: 'vendor@example.test' },
    { active: false, role: 'staff', email: 'inactive@example.test' },
  ];
  const logs = new Map();
  const sent = [];
  const supabase = { from(table) {
    if (table === 'profiles') {
      const filters = [];
      const chain = {
        select: () => chain,
        order: () => chain,
        eq(key, value) { filters.push((row) => row[key] === value); return chain; },
        in(key, values) { filters.push((row) => values.includes(row[key])); return chain; },
        range: (first, last) => ({ data: profiles.filter((row) => filters.every((filter) => filter(row))).slice(first, last + 1) }),
      };
      return chain;
    }
    assert.equal(table, 'notification_logs');
    return {
      insert(row) {
        if (logs.has(row.id)) return { error: { code: '23505' } };
        logs.set(row.id, row);
        return {};
      },
      select: () => ({ eq: (_key, id) => ({ single: () => ({ data: logs.get(id) }) }) }),
      update: (patch) => ({ eq: (_key, id) => { Object.assign(logs.get(id), patch); return {}; } }),
    };
  } };
  const router = createAdminAnnouncementsRouter({ supabase, sendMail: async (message) => { sent.push(message); } });
  const request = (url, body) => new Promise((resolve, reject) => {
    const response = {
      code: 200,
      set() {},
      status(code) { this.code = code; return this; },
      json(data) { resolve({ status: this.code, json: data }); },
    };
    router.handle({ url, method: body ? 'POST' : 'GET', headers: {}, body,
      user: { id: 'administrator', email: 'admin@example.test' } }, response, reject);
  });
  return { request, profiles, sent };
}

test('a test send uses the configured test inbox only', async () => {
  const { request, sent } = fixture();
  assert.equal((await request('/test', { ...draft, email: 'other@example.test' })).status, 400);
  assert.equal((await request('/test', draft)).status, 200);
  assert.deepEqual(sent[0], { ...draft, subject: '[TEST] Facilities update', recipients: ['SaiKrishnaKodam@Applywizz.ai'], test: true });
});

test('bulk send verifies the reviewed audience and rejects duplicate submissions', async () => {
  const { request, sent, profiles } = fixture();
  const first = await request('/audience');
  assert.equal(first.json.count, 2);
  profiles.push({ active: true, role: 'staff', email: 'new@example.test' });
  assert.equal((await request('/send', { ...draft, audienceVersion: first.json.audienceVersion })).status, 409);
  const updated = await request('/audience');
  const confirmed = { ...draft, audienceVersion: updated.json.audienceVersion };
  assert.equal((await request('/send', confirmed)).status, 200);
  assert.equal((await request('/send', confirmed)).status, 409);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].recipients, ['admin@example.test', 'new@example.test', 'staff@example.test']);
});

test('test and bulk sends accept a PNG poster and reject a mismatched image type', async () => {
  const { request, sent } = fixture();
  const poster = {
    contentType: 'image/png',
    contentBytes: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+XJ1sAAAAASUVORK5CYII=',
  };
  assert.equal((await request('/test', { ...draft, poster: { ...poster, contentType: 'image/jpeg' } })).status, 400);
  assert.equal((await request('/test', { ...draft, poster })).status, 200);
  const { json: { audienceVersion } } = await request('/audience');
  assert.equal((await request('/send', { ...draft, poster, audienceVersion })).status, 200);
  assert.deepEqual(sent.map((message) => message.poster), [poster, poster]);
});

test('preview formats numbered points and escapes raw HTML', async () => {
  const { request, sent } = fixture();
  const body = 'Hello <img src=x>\n\n1. **Book a token**\n2. *Wait your turn*\n\n**Regards,**\\\nSnackify Team';
  const { status, json } = await request('/preview', { ...draft, body });
  assert.equal(status, 200);
  assert.equal(json.formattedBody, '<p>Hello &lt;img src=x&gt;</p><ol style="list-style-type:decimal;list-style-position:outside;padding-left:28px"><li><strong>Book a token</strong></li><li><em>Wait your turn</em></li></ol><p><strong>Regards,</strong><br>Snackify Team</p>');
  assert.equal(sent.length, 0);
});

test('poster upload accepts 2 MB and rejects larger images', async () => {
  const { request } = fixture();
  function jpegPoster(size) {
    const bytes = Buffer.alloc(size);
    bytes.set([0xff, 0xd8, 0xff]);
    bytes.set([0xff, 0xd9], size - 2);
    return { contentType: 'image/jpeg', contentBytes: bytes.toString('base64') };
  }
  const limit = 2 * 1024 * 1024;
  assert.equal((await request('/test', { ...draft, poster: jpegPoster(limit) })).status, 200);
  assert.equal((await request('/test', { ...draft, poster: jpegPoster(limit + 1) })).status, 400);
});
