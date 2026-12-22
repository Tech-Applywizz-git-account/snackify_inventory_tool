import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const proofSchemaFiles=[
  'nine-table-proof.sql','allocation-proof.sql','finance-proof.sql','access-proof.sql',
  'staff-operations-proof.sql','scan-cutover-proof.sql','release-email-proof.sql',
];
const source=file=>readFile(new URL(file,import.meta.url),'utf8');
const checksum=value=>createHash('sha256').update(value).digest('hex');

export async function buildSchemaRehearsal() {
  const [catalog,...sources]=await Promise.all(['rehearsalCatalog.sql',...proofSchemaFiles].map(source));
  const preflight=catalog.trim();
  const postflight=`SELECT count(*)::int AS vendor_tables,
  count(*) FILTER (WHERE rowsecurity)::int AS rls_enabled_tables,
  count(*) FILTER (WHERE
    has_table_privilege('anon',format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,DELETE')
    OR has_table_privilege('authenticated',format('%I.%I',schemaname,tablename),'SELECT,INSERT,UPDATE,DELETE')
  )::int AS tables_with_client_access
FROM pg_catalog.pg_tables WHERE schemaname='vendor_schema_proof'`;
  const guard=`DO $rehearsal$
DECLARE report jsonb;
BEGIN
  SELECT checks.preflight INTO report FROM (
${preflight}
  ) checks;
  IF report IS DISTINCT FROM '{"shared_column_issues":[],"missing_roles":[],"existing_public_vendor_relations":[],"existing_rehearsal_schema":false}'::jsonb THEN
    RAISE EXCEPTION 'Nine-table rehearsal preflight failed: %', report;
  END IF;
END;
$rehearsal$;`;
  const assertCatalog=`DO $rehearsal$
DECLARE result record;
BEGIN
  SELECT * INTO result FROM (
${postflight}
  ) counts;
  IF result.vendor_tables<>9 OR result.rls_enabled_tables<>9 OR result.tables_with_client_access<>0 THEN
    RAISE EXCEPTION 'Nine-table rehearsal catalog check failed: %', row_to_json(result);
  END IF;
END;
$rehearsal$;`;
  const install=[
    '-- Disposable PostgreSQL rehearsal only. Apply to a clean database with the existing shared tables.',
    '-- Installs two triggers on shared tables. Keep this package outside active production migrations.',
    'BEGIN;',
    "SET LOCAL lock_timeout='5s';",
    guard,
    ...sources.map((sql,index)=>`-- Source: ${proofSchemaFiles[index]}\n${sql.trim()}`),
    assertCatalog,
    'COMMIT;',
    '',
  ].join('\n\n');
  const files={
    'preflight-read-only.sql':preflight+';\n',
    'install-rehearsal.sql':install,
    'postflight-read-only.sql':postflight+';\n',
  };
  const manifest={
    schema:'vendor_schema_proof',physical_vendor_tables:9,scope:'disposable PostgreSQL rehearsal',
    sources:proofSchemaFiles.map((file,index)=>({file,sha256:checksum(sources[index])})),
    artifacts:Object.entries(files).map(([file,value])=>({file,sha256:checksum(value)})),
  };
  return {...files,'manifest.json':JSON.stringify(manifest,null,2)+'\n'};
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const output=process.argv[2];
  if(!output)throw Error('Supply a directory for the rehearsal package.');
  const files=await buildSchemaRehearsal();
  await mkdir(output,{recursive:true});
  await Promise.all(Object.entries(files).map(([name,bytes])=>writeFile(join(output,name),bytes)));
  console.log(`Wrote nine-table rehearsal package to ${resolve(output)}`);
}
