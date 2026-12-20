import { sessionProfile } from './allocationRepository.mjs';
import { fail, row, schema } from './staffOperationsRepository.mjs';

export function createPreviewWorkspace(db, access, invoices) {
  return {
    context:(actor,sid)=>db.transaction(async tx=>{
      const {role} = await sessionProfile(tx,actor,sid);
      const {name} = await row(tx,'SELECT full_name AS name FROM public.profiles WHERE id=$1',[actor]);
      if(role!=='vendor')return {role,name,access_scope:'full',authorization_stamp:role};
      const member=await row(tx,`SELECT role,generation,version,permission_version,credential_state
        FROM ${schema}.vendor_memberships WHERE profile_id=$1 AND active`,[actor]);
      if(!member)fail(403,'FORBIDDEN','Current vendor membership required.');
      const authorization_stamp=JSON.stringify(member);
      const identity=member.role==='owner'
        ?await access.ownerCheck(tx,actor,sid):null;
      if(identity)return {role:'owner',name,access_scope:'full',vendor_id:identity.vendor.id,
        vendor_name:identity.vendor.name,authorization_stamp};
      // The staff repository opens its own transaction. Resolve the context below.
      return {role:'vendor_staff',name,authorization_stamp};
    }).then(async context=>{
      if(context.role!=='vendor_staff')return context;
      const identity=await access.staff.context(actor,sid,'session');
      return {...context,access_scope:identity.access_scope,vendor_id:identity.vendor.id,
        vendor_name:identity.vendor.name,permissions:identity.permissions};
    }),
    async finance(actor,sid,month) {
      const items=await invoices.read(actor,sid,null,month);
      const queue=items.map(({id,vendor_name,invoice_number,status,financials})=>({
        id,vendor_name,invoice_number,status,outstanding_paise:financials.outstanding_paise,
      }));
      return {
        submitted_count:queue.filter(i=>i.status==='submitted').length,
        returned_count:queue.filter(i=>i.status==='returned').length,
        outstanding_paise:queue.filter(i=>i.status==='approved').reduce((total,i)=>total+BigInt(i.outstanding_paise),0n).toString(),
        queue,
      };
    },
    staff:(actor,sid)=>db.transaction(async tx=>{
      const {vendor}=await access.ownerCheck(tx,actor,sid);
      return row(tx,`SELECT count(*) FILTER (WHERE credential_state='password_required')::int AS password_required_count,
        count(*) FILTER (WHERE credential_state='ready' AND NOT scan_meals)::int AS needs_access_count
        FROM ${schema}.vendor_memberships WHERE role='staff' AND active AND vendor_id=$1`,[vendor.id]);
    }),
  };
}
