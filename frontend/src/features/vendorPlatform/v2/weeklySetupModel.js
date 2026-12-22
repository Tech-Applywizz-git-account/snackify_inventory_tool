// Form convenience only: persisted schedules and the API remain single-shift.
export const defaultTiming = shift => shift === 'night'
  ? {publish_time:'00:15',publish_day_offset:0,response_time:'09:00',response_day_offset:0,start_time:'23:00',end_time:'24:00',confirmed:false}
  : {publish_time:'20:30',publish_day_offset:-1,response_time:'22:30',response_day_offset:-1,start_time:'13:00',end_time:'14:00',confirmed:false};
function paise(value){if(!/^\d+(\.\d{1,2})?$/.test(value||''))throw Error('Enter a valid rate in rupees with at most two decimal places.');const [whole,cents='']=value.split('.');const result=Number(whole)*100+Number(cents.padEnd(2,'0'));if(!Number.isSafeInteger(result)||result<1||result>10000000)throw Error('Rate must be between ₹0.01 and ₹100,000.');return result;}
function validateTiming(t){
 const time=v=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v||'');
 if(!t||!time(t.publish_time)||!time(t.response_time)||!time(t.start_time)||!(time(t.end_time)||t.end_time==='24:00')||![-1,0].includes(t.publish_day_offset)||![-1,0].includes(t.response_day_offset))throw Error('Enter valid operational times for each shift.');
 const minutes=(v,offset=0)=>offset*1440+Number(v.slice(0,2))*60+Number(v.slice(3));
 if(!(minutes(t.publish_time,t.publish_day_offset)<minutes(t.response_time,t.response_day_offset)&&minutes(t.response_time,t.response_day_offset)<minutes(t.start_time)&&minutes(t.start_time)<minutes(t.end_time)))throw Error('Publication, response deadline and service times must be in order for each shift.');
}
export function weeklyPayloads(form,choices){
 const lines=choices.map(choice=>{const l=form.lines[choice];if(l?.extra===''||l?.extra===undefined||!/^\d+$/.test(String(l.extra))||Number(l.extra)>1000000)throw Error('Enter whole-number billable extras, including 0 when none.');return{choice,rate_paise:paise(l.rate),extra_qty:Number(l.extra)};});
 const shifts=form.shift==='both'?['day','night']:[form.shift];
 return shifts.map(shift=>{const timing=form.shift==='both'&&shift==='night'?form.dinnerTiming:form.timing;if(!timing?.confirmed)throw Error('Confirm operational times for each selected shift.');validateTiming(timing);return{...(form.id?{id:form.id}:{}),weekday:form.weekday,shift,vendor_id:form.vendor_id,effective_from:form.effective_from,effective_to:form.effective_to||null,expected_version:form.expected_version,lines:structuredClone(lines),timing:{...timing}};});
}
export async function saveWeeklyBatch(payloads,save){const saved=[];for(let i=0;i<payloads.length;i++){try{saved.push(await save(payloads[i]));}catch(error){error.saved=saved;error.pending=payloads.slice(i);error.uncertain=!error.status||error.status>=500;throw error;}}return saved;}
