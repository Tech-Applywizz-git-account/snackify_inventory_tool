function fail(status,code,message){throw Object.assign(new Error(message),{status,code});}
function date(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const stamp=new Date(value+'T00:00:00Z');return Number.isFinite(+stamp)&&stamp.toISOString().slice(0,10)===value;}
function istDate(now){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);return ['year','month','day'].map(type=>parts.find(p=>p.type===type).value).join('-');}
export function createMealRatingService({repo,resolveOwnerContext,clock=()=>new Date()}){
 return {async list(user,sessionId,query={}){
  const context=await resolveOwnerContext(user,sessionId);
  if(!context?.vendor?.id||context.membership?.role!=='owner'||context.membership?.status==='inactive')fail(403,'VENDOR_ACCESS_DENIED','Active business owner access is required.');
  const allowed=new Set(['from','to','meal_type','rating','comments_only','limit','cursor','sort']);if(Object.keys(query).some(k=>!allowed.has(k)))fail(400,'INVALID_INPUT','Unsupported meal-rating filter.');
  const today=istDate(clock());const from=query.from??new Date(Date.parse(today+'T00:00:00Z')-6*86400000).toISOString().slice(0,10),to=query.to??today;
  if(!date(from)||!date(to)||from>to||(Date.parse(to)-Date.parse(from))/86400000>=62)fail(400,'INVALID_INPUT','Choose a valid date range of at most 62 dates.');
  const mealType=query.meal_type??'all';if(!['all','veg','non_veg'].includes(mealType))fail(400,'INVALID_INPUT','Choose all, vegetarian or non-vegetarian.');
  const rating=query.rating??'all';if(typeof rating!=='string'||!['all','low','1','2','3','4','5'].includes(rating))fail(400,'INVALID_INPUT','Choose all ratings, 1–2 stars, or a rating from 1 to 5.');
  const comments=query.comments_only??'false';if(typeof comments!=='string'||!['true','false'].includes(comments))fail(400,'INVALID_INPUT','Written-comments filter must be true or false.');
  const commentsOnly=comments==='true';
  const sort=query.sort??'newest';if(!['newest','lowest','highest'].includes(sort))fail(400,'INVALID_INPUT','Choose newest, lowest or highest rating first.');
  const raw=query.limit??'25';if(!['string','number'].includes(typeof raw)||!/^[1-9]\d{0,2}$/.test(String(raw))||Number(raw)>100)fail(400,'INVALID_INPUT','Page size must be an integer from 1 to 100.');
  const vendorId=context.vendor.id;let cursor=null;
  if(query.cursor!==undefined){try{if(typeof query.cursor!=='string'||query.cursor.length>1200||!query.cursor)throw Error();cursor=JSON.parse(Buffer.from(query.cursor,'base64url').toString());if(cursor.vendorId!==vendorId||cursor.from!==from||cursor.to!==to||cursor.mealType!==mealType||cursor.rating!==rating||cursor.commentsOnly!==commentsOnly||(cursor.sort??'newest')!==sort||(sort!=='newest'&&(!Number.isInteger(cursor.rating_value)||cursor.rating_value<1||cursor.rating_value>5))||typeof cursor.id!=='string'||cursor.id.length>100||typeof cursor.submitted_at!=='string'||!Number.isFinite(Date.parse(cursor.submitted_at)))throw Error();}catch{fail(400,'INVALID_INPUT','The page cursor does not match these filters. Refresh the ratings.');}}
  const result=await repo.readRatings({vendorId,from,to,mealType,rating,commentsOnly,sort,limit:Number(raw),cursor});
  const reviews=result.reviews.map(r=>Object.fromEntries(['id','service_id','meal_date','shift','service_start_at','service_end_at','meal_type','rating','vibe','comment','submitted_at'].map(key=>[key,r[key]??null])));
  const last=reviews.at(-1);const next=result.hasMore&&last?Buffer.from(JSON.stringify({vendorId,from,to,mealType,rating,commentsOnly,sort,rating_value:last.rating,id:last.id,submitted_at:last.submitted_at})).toString('base64url'):null;
  return {filters:{from,to,meal_type:mealType,rating,comments_only:comments,limit:Number(raw),shift:'day'},summary:result.summary,reviews,page:result.page,next_cursor:next,simulated:result.simulated===true};
 }};
}
