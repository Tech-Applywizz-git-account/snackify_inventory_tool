import { randomUUID } from 'node:crypto';
import { menuForDate } from '../../src/lib/mealMenu.js';
import { createReviewInvoicePdf } from '../../local/reviewInvoicePdf.mjs';

export const defaultClock='2027-02-03T13:01:00+05:30';
export const demoAccounts={
  internal:{
    leadership:{email:'admin@example.com',password:'LocalAdmin123!',name:'Local Administrator'},
    finance:{email:'finance@example.com',password:'LocalFinance123!',name:'Local Finance'},
    office_boy:{email:'office@example.com',password:'LocalOffice123!',name:'Local Office'},
    facility_manager:{email:'facility@example.com',password:'LocalFacility123!',name:'Local Facility'},
  },
  employees:[
    {email:'lunch-employee@example.com',name:'Demo Lunch Employee',shift:'morning'},
    {email:'lunch-skip@example.com',name:'Demo Lunch Skip',shift:'morning'},
    {email:'dinner-employee@example.com',name:'Demo Dinner Employee',shift:'night'},
    {email:'dinner-skip@example.com',name:'Demo Dinner Skip',shift:'night'},
  ],
  owner:{identifier:'compact-owner@example.com',password:'CompactOwner123!'},
  other:{identifier:'compact-other@example.com',password:'CompactOther123!'},
  staff:{phone:'+919900000231',password:'CompactStaff123!'},
};
const timing={
  day:{publish_time:'20:30',publish_day_offset:-1,response_time:'22:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:true},
  night:{publish_time:'00:15',publish_day_offset:0,response_time:'09:00',response_day_offset:0,start_time:'23:00',end_time:'24:00',confirmed:true},
};
const dates=['2027-02-01','2027-02-02','2027-02-03','2027-02-04'];

export async function seedPreview(db, base, setClock, inbox) {
  async function request(path, {token,body,method=body?'POST':'GET'}={}) {
    const json=body&&!(body instanceof FormData);
    const response=await fetch(base+path,{method,headers:{
      ...(json?{'Content-Type':'application/json'}:{}),
      ...(token?{Authorization:'Bearer '+token}:{}),
      'Idempotency-Key':randomUUID(),
    },body:json?JSON.stringify(body):body});
    const result=await response.json();
    if(!response.ok)throw Error(path+' '+response.status+' '+JSON.stringify(result));
    return result.access_token?result:result.data??result;
  }

  const root='/api/vendor-platform';
  const auth='/api/auth/vendor-platform';
  const admin=(await request('/__local/role-login',{body:credentials('leadership')})).access_token;
  const officeSession=await request('/__local/role-login',{body:credentials('office_boy')});
  const office=officeSession.access_token;
  const finance=(await request('/__local/role-login',{body:credentials('finance')})).access_token;
  async function onboard(account,name) {
    const business=await request(root+'/admin/vendors',{token:admin,body:{
      name,owner_name:name+' Owner',owner_email:account.identifier,
    }});
    const invite=inbox.find(entry=>entry.email===account.identifier);
    const token_hash=new URLSearchParams(new URL(invite.link).hash.slice(1)).get('token_hash');
    await request(auth+'/accept',{body:{token_hash,password:account.password}});
    return {id:business.vendor.id,token:(await request(auth+'/login',{body:account})).access_token};
  }
  const business=await onboard(demoAccounts.owner,'Cedar Kitchen');
  const other=await onboard(demoAccounts.other,'Harbor Kitchen');
  const owner=business.token;
  const staff=await request(root+'/staff',{token:owner,body:{
    name:'Local Serving Staff',phone_e164:demoAccounts.staff.phone,reason:'Assignment fixture',
  }});
  const staffStart=await request(auth+'/staff/login',{body:{phone:demoAccounts.staff.phone,password:staff.temporary_password}});
  await request(root+'/staff/change-password',{token:staffStart.access_token,body:{
    current_password:staff.temporary_password,new_password:demoAccounts.staff.password,
  }});
  const staffPath=root+'/staff/'+staff.staff_id;
  await request(staffPath+'/permissions',{token:owner,method:'PUT',body:{
    expected_version:0,scan_meals:true,reverse_own_scans:true,reason:'Allow serving staff scans',
  }});

  const services=[],bookings=new Map(),invoiceCases=[];
  for(const [index,date] of dates.entries())for(const shift of ['day','night']){
    const vendor=index===3&&shift==='night'?other:business;
    const choices=menuForDate(date);
    const lines=choices.map((choice,i)=>({choice,rate_paise:i?12500:10000,extra_qty:i?0:2}));
    await request(root+'/admin/weekly-schedule',{token:admin,method:'PUT',body:{
      vendor_id:vendor.id,weekday:index+1,shift,effective_from:date,effective_to:null,expected_version:0,
      timing:timing[shift],lines,
    }});
    for(const [i,choice] of [choices[0],choices[0],choices.at(-1),'skip'].entries()){
      const person=randomUUID(), booking=randomUUID();
      const name=['Asha Patel','Dev Rao','Meera Shah','Ravi Nair'][i];
      await db.query("INSERT INTO public.profiles(id,role,full_name,employee_code) VALUES ($1,'staff',$2,$3)",
        [person,name,'DEMO-'+(index+1)+'-'+shift+'-'+(i+1)]);
      await db.query('INSERT INTO public.employee_cafeteria_preferences VALUES ($1,$2)',[person,shift]);
      await db.query('INSERT INTO public.meal_bookings(id,user_id,meal_date,choice) VALUES ($1,$2,$3,$4)',[booking,person,date,choice]);
      if(index===2&&shift==='day'&&i===0)bookings.set('historical',{booking,choice});
    }
    let service=await request(root+'/admin/services/materialize',{token:admin,body:{meal_date:date,shift}});
    if(index===3 || (index===2&&shift==='night')){
      services.push({id:service.id,date,shift,status:'draft'});
      continue;
    }
    const publishPath=root+'/admin/services/'+service.id;
    const publish=await request(publishPath+'/preview',{token:admin});
    setClock(service.publish_at);
    service=await request(publishPath+'/send-count',{token:admin,body:{
      expected_version:service.version,expected_counts:publish.counts,reason:'Fictional published meal count',
    }});
    const revision=service.current_revision.id;
    const servicePath=root+'/services/'+service.id;
    service=await request(servicePath+'/respond',{token:owner,body:{
      expected_version:service.version,revision_id:revision,decision:'accept',
    }});
    for(const status of ['preparing','dispatched'])
      service=await request(servicePath+'/fulfilment',{token:owner,body:{expected_version:service.version,revision_id:revision,status}});
    setClock(service.service_start_at);
    const cutover='/__local/nine-table/admin/services/'+service.id;
    if(index===2){
      const {booking,choice}=bookings.get('historical');
      const legacyId=randomUUID();
      await db.query(`INSERT INTO public.meal_checkins(id,meal_booking_id,meal_date,meal_choice,checked_in_at,checked_in_by,created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$5)`,[legacyId,booking,date,choice,service.service_start_at,officeSession.user.id]);
      await request(cutover+'/legacy-checkins/'+legacyId+'/import',{token:admin,body:{
        classification:'office',evidence:'Fictional office log matched to the published booking',
      }});
      await request(staffPath+'/services/'+service.id,{token:owner,method:'PUT',body:{
        expected_version:0,active:true,reason:'Assign serving staff to the live demo',
      }});
    }else{
      await request(root+'/operations/services/'+service.id+'/delivery',{token:office,body:{
        expected_version:service.version,revision_id:revision,result:'delivered',reason:'Fictional confirmed delivery',
      }});
      service=await request(servicePath,{token:owner});
      invoiceCases.push(service);
    }
    await request(cutover+'/scan-cutover',{token:admin,body:{
      expected_version:service.version,opens_at:service.service_start_at,closes_at:service.service_end_at,
      reversal_until:new Date(Date.parse(service.service_end_at)+3600000).toISOString(),reason:'Fictional scan window',
    }});
    services.push({id:service.id,date,shift,status:index===2?'scan-and-delivery':'delivered'});
  }

  setClock(defaultClock);
  const invoices=[];
  for(const [index,stage] of ['awaiting','returned','partial','paid'].entries()){
    const service=invoiceCases[index], invoice_number='DEMO-COMPACT-'+stage.toUpperCase();
    const total=Number(service.current_revision.total_paise);
    const upload=new FormData();
    upload.append('file',new Blob([await createReviewInvoicePdf({number:invoice_number,date:service.meal_date,totalPaise:total})],
      {type:'application/pdf'}),invoice_number+'.pdf');
    const file=await request(root+'/invoice-files',{token:owner,body:upload});
    let invoice=await request(root+'/invoices',{token:owner,body:{
      invoice_number,invoice_date:'2027-02-03',billing_month:'2027-02',declared_total_paise:total,
      file_id:file.id,service_ids:[service.id],expected_version:0,
    }});
    const path=root+'/invoices/'+invoice.id;
    if(stage!=='awaiting'){
      const returning=stage==='returned';
      invoice=await request(path+'/review',{token:finance,body:{
        expected_version:invoice.version,decision:returning?'return':'approve',
        ...(returning?{reason:'Please upload a clearer copy of the invoice.'}:{}),
      }});
    }
    if(stage==='partial'||stage==='paid'){
      const amount=stage==='paid'?total:Math.floor(total/2);
      invoice=await request(path+'/payments',{token:finance,body:{
        amount_paise:amount,payment_date:'2027-02-03',method:'bank_transfer',reference:'DEMO-'+stage,
        expected_payment_version:invoice.financials.payment_version,expected_outstanding_paise:invoice.financials.outstanding_paise,
      }});
    }
    invoices.push({id:invoice.id,number:invoice.invoice_number,stage});
  }
  for(const token of [admin,office,finance,owner,other.token,staffStart.access_token])
    await request('/__local/logout',{token,body:{}});
  return {now:defaultClock,month:'2027-02',services,invoices};
}

function credentials(role) {
  const {email,password}=demoAccounts.internal[role];
  return {email,password};
}
