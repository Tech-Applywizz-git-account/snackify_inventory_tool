export function createStaffClient(request){const base='/api/vendor-platform';const post=async(path,body,key)=>(await request(base+path,{body,headers:{'Idempotency-Key':key}})).data;return{
 serviceStaff:async(id,query={})=>(await request(base+`/services/${id}/staff-assignments?`+new URLSearchParams(query))).data,
 staffPermissions:async(id,range)=>(await request(base+`/staff/${id}/permissions?`+new URLSearchParams(range))).data,
 setStaffPermissions:async(id,body,key)=>(await request(base+`/staff/${id}/permissions`,{method:'PUT',body,headers:{'Idempotency-Key':key}})).data,
 assignStaffService:async(id,service,body,key)=>(await request(base+`/staff/${id}/services/${service}`,{method:'PUT',body,headers:{'Idempotency-Key':key}})).data,
 assignedServices:async range=>(await request(base+'/assigned-services?'+new URLSearchParams(range))).data,
 staff:async()=>(await request(base+'/staff')).data,
 createStaff:(body,key)=>post('/staff',body,key),resetStaff:(id,body,key)=>post(`/staff/${id}/reset`,body,key),deactivateStaff:(id,body,key)=>post(`/staff/${id}/deactivate`,body,key),reactivateStaff:(id,body,key)=>post(`/staff/${id}/reactivate`,body,key),changeStaffPassword:(body,key)=>post('/staff/change-password',body,key),
};}
