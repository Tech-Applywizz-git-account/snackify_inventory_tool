import {todayIST,validDate} from './policy.js';
export const addDays=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
export function validRange(range){return validDate(range.from)&&validDate(range.to)&&range.from<=range.to&&Date.parse(range.to)-Date.parse(range.from)<=30*86400000;}
export function readDailyRange(params){
 const fallback=validDate(params.get('date'))?params.get('date'):todayIST();
 const candidate={from:params.get('from'),to:params.get('to')};
 return {...(validRange(candidate)?candidate:{from:fallback,to:fallback}),shift:['day','night'].includes(params.get('shift'))?params.get('shift'):'all'};
}
export const rangeKey=range=>[range.from,range.to,range.shift].join(':');
export function datePreset(range,day=todayIST()){
 if(range.from===day&&range.to===day)return 'today';
 if(range.from===addDays(day,1)&&range.to===range.from)return 'tomorrow';
 if(range.from===addDays(day,-1)&&range.to===range.from)return 'yesterday';
 if(range.from===day&&range.to===addDays(day,6))return 'next7';
 return range.from===addDays(day,-6)&&range.to===day?'past7':'custom';
}
export const needsAttention=row=>(row.issues||[]).some(issue=>issue.severity!=='info');
export const sumCounts=(rows,key)=>rows?rows.reduce((n,line)=>n+line[key],0):null;
export function countsDiffer(row){
 if(!row.current_counts||!row.published_counts)return false;
 const choices=new Set([...row.current_counts,...row.published_counts].map(l=>l.choice));
 return [...choices].some(choice=>{
  const current=row.current_counts.find(l=>l.choice===choice),published=row.published_counts.find(l=>l.choice===choice);
  return !current||!published||current.booked_qty!==published.booked_qty||current.extra_qty!==published.extra_qty;
 });
}
