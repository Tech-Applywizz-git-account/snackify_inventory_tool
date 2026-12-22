// Operator maintenance only. No public route, scheduler, or automatic execution.
if(process.argv[2]!=='--execute'){
 console.log('No changes made. After approving the target environment and retention policy, run with --execute [limit 1–25].');
}else{
 await import('dotenv/config');
 const {supabaseAdmin}=await import('../src/lib/supabase.js');
 const {createStaffCheckinRepository}=await import('../src/features/vendorPlatform/staffCheckinRepository.js');
 const {createStaffCheckinStorage}=await import('../src/features/vendorPlatform/staffCheckinStorage.js');
 const {cleanupStaffCheckinPhotos}=await import('../src/features/vendorPlatform/staffCheckinCleanup.js');
 const {compactConnection,openCompactStagingDatabase}=await import('../src/features/vendorPlatform/compactStagingDatabase.js');
 const {createCompactVendorRepositories}=await import('../src/features/vendorPlatform/compactRepositories.js');
 if(process.env.VENDOR_STAFF_CHECKIN_SCHEMA_READY!=='true')throw Error('Check-in schema must be reviewed and ready.');
 const staging=compactConnection(process.env);
 const db=staging?await openCompactStagingDatabase(staging):null;
 try{
  const repo=db?createCompactVendorRepositories(db).checkin:createStaffCheckinRepository(supabaseAdmin);
  console.log(JSON.stringify(await cleanupStaffCheckinPhotos({repo,storage:createStaffCheckinStorage({url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY}),limit:process.argv[3]===undefined?25:Number(process.argv[3])})));
 }finally{await db?.close();}
}
