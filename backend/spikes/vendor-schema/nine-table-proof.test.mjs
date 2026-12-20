import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const migrations = new URL('../../tests/fixtures/legacy-vendor/', import.meta.url);
const mapping = new URL('../../../docs/superpowers/specs/2026-12-07-vendor-schema-table-mapping.csv', import.meta.url);
const proof = new URL('./nine-table-proof.sql', import.meta.url);

test('the mapping covers every physical vendor table created by migrations 0061–0083', async () => {
  const files = (await readdir(migrations)).filter(name => /^00(?:6[1-9]|7[0-9]|8[0-3])_.*\.sql$/.test(name));
  const sources = await Promise.all(files.map(name => readFile(new URL(name, migrations), 'utf8')));
  const tables = sources.flatMap(sql => [...sql.matchAll(/^CREATE TABLE (?:public\.)?(\w+)/gim)].map(match => match[1]));
  const rows = (await readFile(mapping, 'utf8')).trim().split(/\r?\n/).slice(1).map(row => row.split(','));
  assert.equal(tables.length, 55);
  assert.equal(new Set(rows.map(([source]) => source)).size, rows.length);
  assert.deepEqual(rows.map(([source]) => source).sort(), tables.sort());
  assert.equal(new Set(rows.map(([, destination]) => destination)).size, 9);
});

test('nine physical tables preserve core relational and payment constraints', async () => {
  const db = new PGlite();
  try {
    await db.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE TABLE public.profiles (id uuid PRIMARY KEY)');
    await db.exec(await readFile(proof, 'utf8'));
    await db.exec('SET search_path = vendor_schema_proof, public');
    const catalog = await db.query(`
      SELECT c.relname, c.relrowsecurity, has_table_privilege('authenticated', c.oid, 'INSERT') AS direct_write
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'vendor_schema_proof' AND c.relkind IN ('r', 'p')
      ORDER BY c.relname
    `);
    assert.equal(catalog.rows.length, 9);
    assert.ok(catalog.rows.every(row => row.relrowsecurity && !row.direct_write));
    const destinations = new Set((await readFile(mapping, 'utf8')).trim().split(/\r?\n/).slice(1).map(row => row.split(',')[1]));
    assert.deepEqual(new Set(catalog.rows.map(row => row.relname)), destinations);

    const insertId = async (sql, params) => (await db.query(sql + ' RETURNING id', params)).rows[0].id;
    const a = await insertId('INSERT INTO vendors (name) VALUES ($1)', ['Everyday Kitchen']);
    const b = await insertId('INSERT INTO vendors (name) VALUES ($1)', ['Second Kitchen']);
    const profile = await insertId('INSERT INTO public.profiles VALUES (gen_random_uuid())');
    const staff = await insertId("INSERT INTO vendor_memberships (vendor_id, profile_id, role) VALUES ($1,$2,'staff')", [a, profile]);
    const schedule = await insertId("INSERT INTO vendor_services (vendor_id,kind,shift,weekday,effective_from) VALUES ($1,'schedule','day',3,'2027-02-01')", [a]);
    const service = await insertId("INSERT INTO vendor_services (vendor_id,kind,shift,meal_date,source_id) VALUES ($1,'service','day','2027-02-03',$2)", [a,schedule]);
    const revision = await insertId('INSERT INTO vendor_service_revisions (service_id,vendor_id,revision_no,total_paise) VALUES ($1,$2,1,100000)', [service,a]);
    await assert.rejects(db.query('UPDATE vendor_service_revisions SET total_paise=1 WHERE id=$1', [revision]), /immutable/);
    await assert.rejects(db.query("INSERT INTO vendor_service_activity (kind,service_id,revision_id,vendor_id,membership_id) VALUES ('assignment',$1,$2,$3,$4)", [service,revision,b,staff]), /foreign key/);
    const booking = '11111111-1111-4111-8111-111111111111';
    const scan = "INSERT INTO vendor_service_activity (kind,service_id,revision_id,vendor_id,booking_id,side) VALUES ('scan',$1,$2,$3,$4,$5)";
    await db.query(scan, [service,revision,a,booking,'office']);
    await db.query(scan, [service,revision,a,booking,'vendor']);
    await assert.rejects(db.query(scan, [service,revision,a,booking,'vendor']), /unique constraint/);

    const upload = (vendor, kind, path) => insertId("INSERT INTO vendor_operations (kind,vendor_id,upload_kind,object_path,ready) VALUES ('upload',$1,$2,$3,true)", [vendor,kind,path]);
    const aFile = await upload(a,'invoice','a/invoice.pdf');
    const aPhoto = await upload(a,'attendance','a/check-in.jpg');
    const bFile = await upload(b,'invoice','b/invoice.pdf');
    const createInvoice = (vendor, number) => insertId("INSERT INTO vendor_financial_documents (kind,vendor_id,invoice_number,status) VALUES ('invoice',$1,$2,'submitted')", [vendor,number]);
    const invoice = await createInvoice(a,'DEMO-001');
    const otherInvoice = await createInvoice(a,'DEMO-002');
    const versionSql = "INSERT INTO vendor_financial_documents (kind,invoice_id,vendor_id,version_no,amount_paise,file_id) VALUES ('invoice_version',$1,$2,1,100000,$3)";
    await assert.rejects(db.query(versionSql, [invoice,a,bFile]), /foreign key/);
    await assert.rejects(db.query(versionSql, [invoice,a,aPhoto]), /foreign key/);
    const version = await insertId(versionSql, [invoice,a,aFile]);
    const approve = "UPDATE vendor_financial_documents SET status='approved',approved_version_id=$2 WHERE id=$1";
    await assert.rejects(db.query(approve, [otherInvoice,version]), /foreign key/);
    const pay = "INSERT INTO vendor_payments (kind,invoice_id,vendor_id,amount_paise,method,reference,active) VALUES ('payment',$1,$2,$3,'bank_transfer',$4,true)";
    await assert.rejects(db.query(pay, [invoice,a,40000,'WIRE-1']), /Approved invoice required/);
    await db.query(approve, [invoice,version]);
    await assert.rejects(db.query("UPDATE vendor_financial_documents SET invoice_number='CHANGED' WHERE id=$1", [invoice]), /immutable/);
    const claim = 'UPDATE vendor_services SET claimed_invoice_id=$2,claimed_version_id=$3,claimed_revision_id=$4,claimed_vendor_id=$5 WHERE id=$1';
    await db.query(claim, [service,invoice,version,revision,a]);
    await db.query('UPDATE vendor_services SET vendor_id=$2 WHERE id=$1', [service,b]);
    await assert.rejects(db.query(claim, [service,otherInvoice,version,revision,a]), /claim is immutable/);
    const first = await insertId(pay, [invoice,a,40000,'WIRE-1']);
    await assert.rejects(db.query('UPDATE vendor_payments SET active=false WHERE id=$1', [first]), /immutable/);
    await assert.rejects(db.query('DELETE FROM vendor_payments WHERE id=$1', [first]), /immutable/);
    await assert.rejects(db.query(pay, [invoice,a,60001,'WIRE-2']), /outstanding balance/);
    await assert.rejects(db.query(pay, [invoice,a,100,' wire-1 ']), /unique constraint/);
    await db.query(pay, [invoice,a,60000,'WIRE-2']);
    await assert.rejects(db.query(pay, [invoice,a,1,'WIRE-3']), /outstanding balance/);
    const reverse = "INSERT INTO vendor_payments (kind,invoice_id,vendor_id,original_id) VALUES ('reversal',$1,$2,$3)";
    await db.query(reverse, [invoice,a,first]);
    await assert.rejects(db.query(reverse, [invoice,a,first]), /Active payment required/);
    await db.query(pay, [invoice,a,40000,'WIRE-1']);
    const totals = await db.query("SELECT sum(amount_paise)::int AS net FROM vendor_payments WHERE kind='payment' AND active");
    assert.equal(totals.rows[0].net, 100000);
  } finally {
    await db.close();
  }
});
