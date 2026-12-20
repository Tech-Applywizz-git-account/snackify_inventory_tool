import {readDailyRange,validRange,addDays} from './dailyOperationsModel.js';
import {todayIST} from './policy.js';
export function monthRange(value){
 if(!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value||''))return null;
 const [year,month]=value.split('-').map(Number);
 return {from:value+'-01',to:new Date(Date.UTC(year,month,0)).toISOString().slice(0,10)};
}
export function readDeliveryFilters(params){
 const monthly=monthRange(params.get('month'));
 const range=monthly&&!params.has('from')?monthly:readDailyRange(params);
 return {from:range.from,to:range.to,shift:['day','night'].includes(params.get('shift'))?params.get('shift'):'all',result:['pending','delivered','not_delivered'].includes(params.get('result'))?params.get('result'):'all'};
}
export const deliveryFilterKey=f=>[f.from,f.to,f.shift,f.result].join(':');
export function deliveryPreset(f){
 const day=todayIST();if(f.from===day&&f.to===day)return 'current';
 if(f.from===addDays(day,-1)&&f.to===f.from)return 'yesterday';
 if(f.from===addDays(day,-6)&&f.to===day)return 'past7';
 const month=monthRange(f.from.slice(0,7));return month&&month.from===f.from&&month.to===f.to?'month':'custom';
}
export {validRange,addDays,todayIST};
