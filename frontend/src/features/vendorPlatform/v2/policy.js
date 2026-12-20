export const todayIST = () => new Date().toLocaleDateString('en-CA', {timeZone:'Asia/Kolkata'});
export function validDate(value) {
  return /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
export const selectedDate = (search, fallback=todayIST()) => {const value=new URLSearchParams(search).get('date');return validDate(value)?value:fallback;};
export const workHref = date => '/vendor/staff-home?'+new URLSearchParams({date:validDate(date)?date:todayIST()});
export function serviceHref(id,date) {
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw Error('Invalid meal service');
  return '/vendor/services/'+id+'/scan?'+new URLSearchParams({date:validDate(date)?date:todayIST()});
}
export function staffAdmission(identity) {
  if(!identity)return 'signin';
  if(!identity.external || identity.membership_role==='owner')return 'unsupported';
  if(!identity.membership_role)return 'loading';
  if(identity.membership_role!=='staff')return 'unsupported';
  if(identity.access_scope!=='full')return 'password';
  if(!identity.staff_assignment_feature_enabled)return 'disabled';
  return 'allowed';
}
