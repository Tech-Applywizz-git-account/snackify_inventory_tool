import {vendorError} from './service.js';
export function createAutomaticReleaseRepository(db){
 async function call(name,body){const {data,error}=await db.rpc(name,body);if(error)throw vendorError(503,'RELEASE_UNAVAILABLE','Publication status is unavailable. Refresh before retrying.');return data;}
 return {
  status:({meal_date,shift})=>call('vendor_release_status',{p_date:meal_date,p_shift:shift}),
  tick:({meal_date,shift})=>call('vendor_release_tick',{p_date:meal_date,p_shift:shift}),
 };
}
