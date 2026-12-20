import {z} from 'zod';
import {validMealDate,menuForDate} from '../../lib/mealMenu.js';
import {requireVendorAdmin,vendorError} from './service.js';
const input=z.object({meal_date:z.string().refine(validMealDate),shift:z.enum(['day','night'])}).strict();
export function createAutomaticReleaseService({repo,config={},countEmail}){
 const parse=body=>{const r=input.safeParse(body);if(!r.success)throw vendorError(400,'INVALID_INPUT','Supply only a meal_date and day/night shift.');return r.data;};
 return {
  enabled:config.enabled===true,
  async status(actor,body){requireVendorAdmin(actor);const value=parse(body);return config.enabled?repo.status(value):{enabled:false,state:'disabled'};},
  async tick(body){
   if(!config.enabled)throw vendorError(404,'FEATURE_DISABLED','Automatic publication is not enabled.');
   const value=parse(body);if(!menuForDate(value.meal_date).length)throw vendorError(422,'CONFIGURATION_INCOMPLETE','No meal service is offered on this date.');
   const result=await repo.tick(value);
   if(result.state==='published'){
    // Queue only. A later existing email worker performs transport. Publication
    // remains committed even if recipients/provider configuration is incomplete.
    try{if(!countEmail)throw new Error('Email unavailable');await countEmail.prepare(value);result.email_queue='queued';}
    catch{result.email_queue='needs_attention';}
   }
   return result;
  },
 };
}
