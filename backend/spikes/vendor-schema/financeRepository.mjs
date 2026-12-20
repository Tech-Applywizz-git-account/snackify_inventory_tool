// Local repository for the existing invoice and payment services.
import { isDeepStrictEqual } from 'node:util';
import { vendorError } from '../../src/features/vendorPlatform/service.js';
import { ownerContext, readAllocationDocument, sessionProfile } from './allocationRepository.mjs';

const schema = 'public';
const fail = (status, code, message) => { throw vendorError(status, code, message); };
const conflict = (code, message) => fail(409, code, message);
const row = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
const rows = async (db, sql, params = []) => (await db.query(sql, params)).rows;
const json = JSON.stringify;

async function scope(db, actor, session, requiredRole, checkOwner) {
  const {role} = await sessionProfile(db, actor, session);
  if (role === 'vendor' && requiredRole !== 'finance') return (await checkOwner(db, actor, session)).vendor.id;
  if (requiredRole !== 'owner' && ['admin','leadership','finance'].includes(role)) return null;
  fail(403, 'FORBIDDEN', 'Active vendor owner or finance access required.');
}

async function lock(db, key) {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',[key]);
}

async function requestReplay(db, actor, vendor, action, target, input, key, run) {
  await lock(db,'nine-table-finance:'+actor+':'+key);
  const prior = await row(db, `SELECT vendor_id, request_action, request_input, request_output
    FROM ${schema}.vendor_operations WHERE kind='request' AND request_domain='finance' AND actor_id=$1 AND request_key=$2`, [actor,key]);
  const storedInput = {target,input};
  if (prior) {
    if ((vendor && prior.vendor_id!==vendor) || prior.request_action!==action || !isDeepStrictEqual(prior.request_input,storedInput))
      conflict('IDEMPOTENCY_CONFLICT', 'Request key already used.');
    return prior.request_output;
  }
  const output = await run();
  await db.query(`INSERT INTO ${schema}.vendor_operations
    (kind,request_domain,vendor_id,subject_id,actor_id,request_key,request_action,request_input,request_output)
    VALUES ('request','finance',$1,$2,$3,$4,$5,$6,$7)`,
  [output.vendor_id,output.id,actor,key,action,json(storedInput),json(output)]);
  return output;
}

async function invoiceRoot(db, id, vendor = null, forUpdate = false) {
  const invoice = await row(db, `SELECT to_jsonb(i) AS value FROM ${schema}.vendor_financial_documents i
    WHERE kind='invoice' AND id=$1 AND ($2::uuid IS NULL OR vendor_id=$2) ${forUpdate?'FOR UPDATE':''}`, [id,vendor]);
  if (!invoice) fail(404, 'NOT_FOUND', 'Invoice not found.');
  return invoice.value;
}

async function readyFile(db, id, vendor, kind='invoice') {
  const file = await row(db, `SELECT id,vendor_id,object_path,ready,filename,mime,bytes,sha256,payment_invoice_id
    FROM ${schema}.vendor_operations WHERE id=$1 AND kind='upload' AND upload_kind=$3
      AND ($2::uuid IS NULL OR vendor_id=$2) AND ready FOR SHARE`, [id,vendor,kind]);
  if (!file) fail(404, 'NOT_FOUND', kind==='invoice'?'Ready invoice attachment required.':'Payment proof not found.');
  return file;
}

async function evidence(db, snapshot, vendor) {
  const service = await readAllocationDocument(db, snapshot.service_id);
  const current = service?.vendor_id===vendor?service:null;
  const revision = current?.current_revision;
  return {
    service_id:snapshot.service_id, meal_date:snapshot.meal_date, shift:snapshot.shift,
    revision_id:revision?.id ?? null,
    stale_count:revision?.id!==snapshot.revision_id,
    response_status:revision?.response_status ?? null,
    delivery_status:current?.delivery.status ?? null,
    delivery_event_id:current?.delivery.events.at(-1)?.id ?? null,
    current_total_paise:revision?.total_paise ?? null,
    current_lines:revision?.lines ?? [],
  };
}

async function invoiceDocument(db, invoice) {
  const versions = await rows(db, `SELECT d.id,d.version_no AS revision_no,d.file_id,
    to_jsonb(d.amount_paise) AS declared_total_paise,to_jsonb(d.amount_paise) AS expected_total_paise,d.services,d.submitted_by,
    jsonb_build_object('id',f.id,'filename',f.filename,'mime',f.mime,'bytes',f.bytes) AS file
    FROM ${schema}.vendor_financial_documents d JOIN ${schema}.vendor_operations f ON f.id=d.file_id
    WHERE d.invoice_id=$1 AND d.kind='invoice_version' ORDER BY d.version_no DESC`, [invoice.id]);
  const current_version = versions.find(v=>v.id===invoice.current_version_id);
  const approved = versions.find(v=>v.id===invoice.approved_version_id);
  const events = await rows(db, `SELECT e.* FROM ${schema}.vendor_events e WHERE subject_id=$1
    ORDER BY occurred_at, audit_order`, [invoice.id]);
  const payments = await rows(db, `SELECT to_jsonb(p) AS value FROM ${schema}.vendor_payments p
    WHERE invoice_id=$1 ORDER BY created_at,id`, [invoice.id]);
  const paymentRows = payments.map(p=>p.value);
  const net = paymentRows.reduce((sum,p)=>sum+(p.kind==='payment'&&p.active?p.amount_paise:0),0);
  const payable = approved?.declared_total_paise ?? 0;
  const current_service_checks = [];
  for (const service of current_version?.services ?? []) current_service_checks.push(await evidence(db,service,invoice.vendor_id));
  const adjustments=[];
  const paymentEvidence=current_service_checks.map(({meal_date,shift,stale_count,...entry})=>entry);
  const payment_clearances=events.filter(e=>e.action==='payment_reconcile').map(e=>({
    id:e.id,invoice_id:invoice.id,approved_by:e.actor_id,created_at:e.occurred_at,reason:e.reason,
    evidence:e.clearance_evidence,adjustment_count:e.clearance_adjustment_count,
  }));
  const cleared=payment_clearances.some(entry=>entry.adjustment_count===adjustments.length
    && isDeepStrictEqual(entry.evidence,paymentEvidence));
  const hold_reason = !approved ? 'UNAPPROVED'
    : current_service_checks.some(e=>e.delivery_status!=='delivered') ? 'DELIVERY_HOLD'
    : current_service_checks.some(e=>e.response_status!=='accepted' || (e.stale_count&&!cleared)) ? 'RECONCILIATION_HOLD'
    : null;
  const vendor = await row(db, `SELECT name FROM ${schema}.vendors WHERE id=$1`,[invoice.vendor_id]);
  return {
    id:invoice.id, vendor_id:invoice.vendor_id, vendor_name:vendor.name,
    invoice_number:invoice.invoice_number, invoice_date:invoice.invoice_date, billing_month:invoice.billing_month,
    status:invoice.status, version:invoice.version, approved_total_paise:approved?payable:null, adjusted_total_paise:payable,
    current_version, versions, events, current_service_checks, approved_snapshot:approved?.services ?? [],
    adjustments, payments:paymentRows.filter(p=>p.kind==='payment'), payment_clearances,
    payment_reversals:paymentRows.filter(p=>p.kind==='reversal').map(p=>({...p,payment_id:p.original_id,reason:p.note})),
    financials:{
      approved_paise:payable, adjusted_total_paise:payable, adjustments_paise:0, net_paid_paise:net,
      outstanding_paise:payable-net, payment_version:paymentRows.length+payment_clearances.length,
      hold:Boolean(hold_reason),hold_reason,evidence:paymentEvidence,
      status:!approved?'unapproved':net===payable?'paid':net?'partial':'unpaid',
    },
  };
}

async function invoiceList(db, vendor, month, approvedOnly = false) {
  const listed = await rows(db, `SELECT to_jsonb(i) AS invoice FROM ${schema}.vendor_financial_documents i
    WHERE kind='invoice' AND ($1::uuid IS NULL OR vendor_id=$1) AND ($2::text IS NULL OR billing_month=$2)
      AND (NOT $3::boolean OR status='approved') ORDER BY invoice_date DESC,invoice_number LIMIT CASE WHEN $3 THEN NULL ELSE 100 END`, [vendor,month,approvedOnly]);
  const results = [];
  for (const {invoice} of listed) results.push(await invoiceDocument(db,invoice));
  return results;
}

async function writeEvent(db, actor, invoice, action, reason = null, fileId = null) {
  await db.query(`INSERT INTO ${schema}.vendor_events (vendor_id,actor_id,action,subject_id,reason,file_id)
    VALUES ($1,$2,$3,$4,$5,$6)`,[invoice.vendor_id,actor,action,invoice.id,reason,fileId]);
}

async function lockServices(db, ids) {
  await db.query(`SELECT id FROM ${schema}.vendor_services WHERE id=ANY($1::uuid[]) AND kind='service' ORDER BY id FOR UPDATE`,[ids]);
}

async function reservation(db, serviceId, invoiceId = null) {
  return row(db, `SELECT i.id,i.invoice_number,i.status FROM ${schema}.vendor_financial_documents i
    JOIN ${schema}.vendor_financial_documents v ON v.id=i.current_version_id
    WHERE i.kind='invoice' AND i.id IS DISTINCT FROM $2::uuid
      AND v.services @> jsonb_build_array(jsonb_build_object('service_id',$1::text)) LIMIT 1`,[serviceId,invoiceId]);
}

function snapshot(service) {
  const revision = service.current_revision;
  return {
    service_id:service.id, revision_id:revision.id, revision_no:revision.revision_no,
    meal_date:service.meal_date, shift:service.shift, lines:revision.lines, amount_paise:Number(revision.total_paise),
  };
}

const validDelivery = service => service.current_revision?.response_status==='accepted' && service.delivery.status==='delivered';

async function uploadOperation(tx, actor, session, mode, input, checkOwner, kind='invoice') {
  const requiredRole=kind==='invoice'?'owner':'finance';
  const actorVendor=await scope(tx,actor,session,mode==='access'?undefined:requiredRole,checkOwner);
  if (mode==='access') {
    const file = await readyFile(tx,input.id,actorVendor,kind);
    if (kind==='invoice') {
      if (!actorVendor && !await row(tx,`SELECT 1 FROM ${schema}.vendor_financial_documents
        WHERE file_id=$1 AND kind='invoice_version'`,[file.id]))
        fail(404,'NOT_FOUND','Invoice attachment not found.');
    } else {
      if (actorVendor && !await row(tx,`SELECT 1 FROM ${schema}.vendor_payments WHERE proof_id=$1 AND kind='payment'`,[file.id]))
        fail(404,'NOT_FOUND','Payment proof not found.');
      await writeEvent(tx,actor,{id:file.payment_invoice_id,vendor_id:file.vendor_id},
        'payment_proof_download_authorized',null,file.id);
    }
    return file;
  }
  const invoice=kind==='payment'?await invoiceRoot(tx,input.invoice_id):null;
  if (invoice && invoice.status!=='approved') conflict('PAYMENT_HOLD','Approved invoice required.');
  const vendor=invoice?.vendor_id??actorVendor;
  const invoiceId=invoice?.id??null;
  if (mode==='ready') {
    await lock(tx,'nine-table-file:'+input.id);
    const file = await row(tx, `SELECT * FROM ${schema}.vendor_operations
      WHERE id=$1 AND vendor_id=$2 AND kind='upload' AND uploaded_by=$3 AND upload_kind=$4
        AND payment_invoice_id IS NOT DISTINCT FROM $5::uuid FOR UPDATE`,
    [input.id,vendor,actor,kind,invoiceId]);
    if (!file) fail(404,'NOT_FOUND','Upload not found.');
    if (!file.ready) await tx.query(`UPDATE ${schema}.vendor_operations SET ready=true WHERE id=$1`,[input.id]);
    return {...file,ready:true};
  }
  if (mode!=='reserve') fail(400,'INVALID_INPUT','Unknown file operation.');
  await lock(tx,'nine-table-upload:'+kind+':'+actor+':'+input.request_key);
  const previous = await row(tx,`SELECT * FROM ${schema}.vendor_operations
    WHERE kind='upload' AND upload_kind=$3 AND uploaded_by=$1 AND upload_request_key=$2`, [actor,input.request_key,kind]);
  if (previous) {
    if (previous.vendor_id!==vendor || previous.payment_invoice_id!==invoiceId
      || ['sha256','bytes','mime','filename'].some(key=>previous[key]!==input[key]))
      conflict('IDEMPOTENCY_CONFLICT','Upload request key already used.');
    // A pending write can be retried with the same verified bytes at the same path.
    return {...previous,reused:previous.ready};
  }
  return row(tx,`INSERT INTO ${schema}.vendor_operations
    (id,kind,vendor_id,upload_kind,object_path,ready,uploaded_by,upload_request_key,filename,mime,bytes,sha256,payment_invoice_id)
    VALUES ($1,'upload',$2,$3,$4,false,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
  [input.id,vendor,kind,(kind==='invoice'?'invoices':'payment-proofs')+'/'+vendor+'/'+input.id,
    actor,input.request_key,input.filename,input.mime,input.bytes,input.sha256,invoiceId]);
}

export function createNineTableInvoiceRepository(db, { checkOwner = ownerContext } = {}) {
  return {
    file:(actor,session,mode,input)=>db.transaction(tx=>uploadOperation(tx,actor,session,mode,input,checkOwner)),
    read:(actor,session,id,month)=>db.transaction(async tx=>{
      const vendor = await scope(tx,actor,session,undefined,checkOwner);
      return id ? invoiceDocument(tx,await invoiceRoot(tx,id,vendor)) : invoiceList(tx,vendor,month);
    }),
    candidates:(actor,session,month)=>db.transaction(async tx=>{
      const vendor = await scope(tx,actor,session,'owner',checkOwner);
      const selected = await rows(tx,`SELECT id FROM ${schema}.vendor_services WHERE kind='service' AND vendor_id=$1
        AND to_char(meal_date,'YYYY-MM')=$2 AND current_revision_id IS NOT NULL ORDER BY meal_date,shift`,[vendor,month]);
      const results = [];
      for (const {id} of selected) {
        const service = await readAllocationDocument(tx,id);
        const reserved = await reservation(tx,id);
        results.push({...service,invoice_eligibility:{
          eligible:!reserved&&validDelivery(service), invoice_id:reserved?.id ?? null, invoice_number:reserved?.invoice_number ?? null,
          count_accepted:service.current_revision.response_status==='accepted', delivery_confirmed:service.delivery.status==='delivered',
          reason:reserved ? 'Service is already on an invoice.' : validDelivery(service) ? null : 'Accepted counts and confirmed delivery required.',
        }});
      }
      return results;
    }),
    submit:(actor,session,input,key)=>db.transaction(async tx=>{
      const vendor = await scope(tx,actor,session,'owner',checkOwner);
      return requestReplay(tx,actor,vendor,'submit',input.invoice_id??null,input,key,async()=>{
        await lock(tx,'nine-table-invoice-vendor:'+vendor);
        const file = await readyFile(tx,input.file_id,vendor);
        const invoiceNumber = input.invoice_number.trim().toLowerCase();
        const serviceIds = [...input.service_ids].sort();
        let invoice, prior;
        if (input.invoice_id) {
          invoice = await invoiceRoot(tx,input.invoice_id,vendor,true);
          if (invoice.status!=='returned'||invoice.version!==input.expected_version)
            conflict('STALE_VERSION','Only a current returned invoice can be revised.');
          prior = (await invoiceDocument(tx,invoice)).current_version;
          if (prior.file_id===file.id) fail(400,'INVALID_INPUT','Upload a replacement invoice document.');
          if (invoice.invoice_number!==invoiceNumber || invoice.invoice_date!==input.invoice_date
            || invoice.billing_month!==input.billing_month || prior.declared_total_paise!==input.declared_total_paise
            || !isDeepStrictEqual(prior.services.map(s=>s.service_id).sort(),serviceIds))
            fail(400,'INVALID_INPUT','Only the invoice document can change during revision.');
          if (await row(tx,`SELECT 1 FROM ${schema}.vendor_financial_documents WHERE invoice_id=$1 AND file_id=$2`,[invoice.id,file.id]))
            fail(400,'INVALID_INPUT','Upload a document not previously submitted on this invoice.');
        } else {
          if (await row(tx,`SELECT 1 FROM ${schema}.vendor_financial_documents WHERE kind='invoice' AND vendor_id=$1 AND invoice_number=$2`,[vendor,invoiceNumber]))
            conflict('INVOICE_CONFLICT','Invoice number already exists.');
          const created = await row(tx,`INSERT INTO ${schema}.vendor_financial_documents AS i
            (kind,vendor_id,invoice_number,status,invoice_date,billing_month)
            VALUES ('invoice',$1,$2,'submitted',$3,$4) RETURNING to_jsonb(i) AS value`,
          [vendor,invoiceNumber,input.invoice_date,input.billing_month]);
          invoice = created.value;
        }
        await lockServices(tx,serviceIds);
        const snapshots = [];
        for (const id of serviceIds) {
          const service = await readAllocationDocument(tx,id);
          if (!service?.current_revision || service.vendor_id!==vendor || !service.meal_date.startsWith(input.billing_month+'-'))
            fail(404,'NOT_FOUND','Selected service is outside this vendor or billing period.');
          if (service.claimed_invoice_id || !validDelivery(service) || await reservation(tx,id,invoice.id))
            conflict('RECONCILIATION_HOLD','Service is already claimed or awaits accepted counts and confirmed delivery.');
          snapshots.push(snapshot(service));
        }
        const total = prior?.declared_total_paise ?? snapshots.reduce((sum,s)=>sum+s.amount_paise,0);
        if (!Number.isSafeInteger(total) || total<=0) fail(400,'INVALID_INPUT','Calculated invoice total is invalid.');
        const version = await row(tx,`INSERT INTO ${schema}.vendor_financial_documents
          (kind,vendor_id,invoice_id,version_no,amount_paise,file_id,services,submitted_by)
          VALUES ('invoice_version',$1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [vendor,invoice.id,(prior?.revision_no??0)+1,total,file.id,json(prior?.services??snapshots),actor]);
        await tx.query(`UPDATE ${schema}.vendor_financial_documents SET status='submitted',current_version_id=$2,version=$3 WHERE id=$1`,
          [invoice.id,version.id,invoice.version+Number(Boolean(prior))]);
        await writeEvent(tx,actor,invoice,'invoice_submitted',null,file.id);
        return invoiceDocument(tx,await invoiceRoot(tx,invoice.id));
      });
    }),
    review:(actor,session,id,input,key)=>db.transaction(async tx=>{
      await scope(tx,actor,session,'finance',checkOwner);
      return requestReplay(tx,actor,null,'review',id,input,key,async()=>{
        const {vendor_id} = await invoiceRoot(tx,id);
        await lock(tx,'nine-table-invoice-vendor:'+vendor_id);
        const invoice = await invoiceRoot(tx,id,null,true);
        if (invoice.status!=='submitted'||invoice.version!==input.expected_version)
          conflict('STALE_VERSION','Only a current submitted invoice can be reviewed.');
        const version = (await invoiceDocument(tx,invoice)).current_version;
        if (input.decision==='approve') {
          await readyFile(tx,version.file_id,vendor_id);
          await lockServices(tx,version.services.map(s=>s.service_id));
          for (const item of version.services) {
            const service = await readAllocationDocument(tx,item.service_id);
            if (!service || service.vendor_id!==vendor_id || !validDelivery(service)
              || service.current_revision.id!==item.revision_id || service.claimed_invoice_id)
              conflict('RECONCILIATION_HOLD','Service evidence changed or is already claimed.');
            await tx.query(`UPDATE ${schema}.vendor_services SET claimed_invoice_id=$2,claimed_version_id=$3,
              claimed_revision_id=$4,claimed_vendor_id=$5 WHERE id=$1`,[item.service_id,id,version.id,item.revision_id,vendor_id]);
          }
        }
        const approved = input.decision==='approve';
        await tx.query(`UPDATE ${schema}.vendor_financial_documents
          SET status=$2,approved_version_id=$3,version=version+1 WHERE id=$1`,[id,approved?'approved':'returned',approved?version.id:null]);
        await writeEvent(tx,actor,invoice,'invoice_'+input.decision,input.reason??null);
        return invoiceDocument(tx,await invoiceRoot(tx,id));
      });
    }),
    adjust() { fail(422,'CONFIGURATION_INCOMPLETE','Adjustments are outside this finance slice.'); },
  };
}

export function createNineTablePaymentRepository(db, clock, { checkOwner = ownerContext } = {}) {
  return {
    file:(actor,session,mode,input)=>db.transaction(tx=>uploadOperation(tx,actor,session,mode,input,checkOwner,'payment')),
    statement:(actor,session,month)=>db.transaction(async tx=>{
      const vendor = await scope(tx,actor,session,undefined,checkOwner);
      const invoices = await invoiceList(tx,vendor,month,true);
      const keys = ['approved_paise','adjustments_paise','net_paid_paise','outstanding_paise'];
      const totals = Object.fromEntries(keys.map(key=>[key,invoices.reduce((sum,item)=>sum+BigInt(item.financials[key]),0n).toString()]));
      return {currency:'INR',billing_month:month,invoices,totals};
    }),
    command:(actor,session,kind,id,input,key)=>db.transaction(async tx=>{
      await scope(tx,actor,session,'finance',checkOwner);
      if (!['record','reverse','reconcile'].includes(kind)) fail(400,'INVALID_INPUT','Unknown payment operation.');
      return requestReplay(tx,actor,null,'payment_'+kind,id,input,key,async()=>{
        const original = kind==='reverse' && await row(tx,`SELECT invoice_id FROM ${schema}.vendor_payments WHERE id=$1 AND kind='payment'`,[id]);
        if (kind==='reverse'&&!original) fail(404,'NOT_FOUND','Payment not found.');
        const invoice = await invoiceRoot(tx,original?.invoice_id??id,null,true);
        if (invoice.status!=='approved') conflict('PAYMENT_HOLD','Approved invoice required.');
        const before = await invoiceDocument(tx,invoice);
        if (before.financials.payment_version!==input.expected_payment_version) conflict('STALE_BALANCE','Payment history changed.');
        if (kind!=='reverse') {
          await lockServices(tx,before.approved_snapshot.map(s=>s.service_id));
        }
        if (kind==='reconcile') {
          const current=await invoiceDocument(tx,invoice);
          const facts=current.financials.evidence;
          if (input.expected_adjustment_count!==current.adjustments.length || !isDeepStrictEqual(input.expected_evidence,facts))
            conflict('STALE_BALANCE','Financial or service evidence changed.');
          if (facts.some(e=>e.delivery_status!=='delivered'||e.response_status!=='accepted'))
            conflict('PAYMENT_HOLD','Accepted counts and confirmed delivery are required before clearance.');
          await tx.query(`INSERT INTO ${schema}.vendor_events
            (vendor_id,actor_id,action,subject_id,reason,clearance_evidence,clearance_adjustment_count)
            VALUES ($1,$2,'payment_reconcile',$3,$4,$5,$6)`,
          [invoice.vendor_id,actor,invoice.id,input.reason,json(facts),current.adjustments.length]);
          return invoiceDocument(tx,invoice);
        }
        if (kind==='record') {
          const {financials} = await invoiceDocument(tx,invoice);
          if (financials.hold) conflict('PAYMENT_HOLD','Resolve delivery and count evidence before recording payment.');
          if (financials.outstanding_paise!==input.expected_outstanding_paise) conflict('STALE_BALANCE','Outstanding balance changed.');
          if (input.amount_paise>financials.outstanding_paise) conflict('PAYMENT_HOLD','Payment exceeds the outstanding balance.');
          if (input.payment_date>clock().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'}))
            fail(400,'INVALID_INPUT','Record actual payments, not future-dated plans.');
          if (input.proof_id) {
            const proof=await readyFile(tx,input.proof_id,invoice.vendor_id,'payment');
            if (proof.payment_invoice_id!==invoice.id) fail(404,'NOT_FOUND','Payment proof not found for this invoice.');
          }
          await lock(tx,'nine-table-payment-ref:'+input.method+':'+input.reference.toLowerCase());
          if (await row(tx,`SELECT 1 FROM ${schema}.vendor_payments WHERE kind='payment' AND active AND method=$1 AND lower(trim(reference))=lower($2)`,[input.method,input.reference]))
            conflict('DUPLICATE_REFERENCE','Payment reference already recorded.');
          await tx.query(`INSERT INTO ${schema}.vendor_payments
            (kind,vendor_id,invoice_id,amount_paise,method,reference,active,payment_date,note,recorded_by,proof_id)
            VALUES ('payment',$1,$2,$3,$4,$5,true,$6,$7,$8,$9)`,
          [invoice.vendor_id,invoice.id,input.amount_paise,input.method,input.reference,input.payment_date,input.note??null,actor,
            input.proof_id??null]);
        } else {
          if (!before.payments.some(p=>p.id===id&&p.active)) conflict('PAYMENT_HOLD','Payment already reversed.');
          await tx.query(`INSERT INTO ${schema}.vendor_payments(kind,vendor_id,invoice_id,original_id,note,recorded_by)
            VALUES ('reversal',$1,$2,$3,$4,$5)`,[invoice.vendor_id,invoice.id,id,input.reason,actor]);
        }
        await writeEvent(tx,actor,invoice,'payment_'+kind,input.reason??input.note??null);
        return invoiceDocument(tx,invoice);
      });
    }),
  };
}
