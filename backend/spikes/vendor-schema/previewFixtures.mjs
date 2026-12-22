import { readFile } from 'node:fs/promises';
import { randomUUID, scryptSync } from 'node:crypto';
import { buildSchemaRehearsal } from './schemaRehearsal.mjs';

export async function createProofSharedTables(db) {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE TABLE public.profiles(id uuid PRIMARY KEY, role text NOT NULL, active boolean NOT NULL DEFAULT true, full_name text, email text, employee_code text, meals_blocked boolean NOT NULL DEFAULT false);
    CREATE TABLE auth.users(id uuid PRIMARY KEY REFERENCES public.profiles(id), email text UNIQUE, phone text UNIQUE, raw_app_meta_data jsonb);
    CREATE TABLE auth.sessions(id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES public.profiles(id));
    CREATE TABLE public.meal_bookings(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES public.profiles(id),
      meal_date date NOT NULL,choice text NOT NULL,booked_at timestamptz,onion_slices text,UNIQUE(user_id,meal_date));
    CREATE TABLE public.meal_checkins(id uuid PRIMARY KEY,meal_booking_id uuid NOT NULL UNIQUE REFERENCES public.meal_bookings(id),
      meal_date date NOT NULL,meal_choice text NOT NULL,checked_in_at timestamptz NOT NULL DEFAULT now(),
      checked_in_by uuid REFERENCES public.profiles(id),created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE public.employee_cafeteria_preferences(user_id uuid PRIMARY KEY REFERENCES public.profiles(id),shift text);
  `);
}

export async function moveCompactTablesToPublic(db) {
  await db.exec(await readFile(new URL('./move-compact-tables-to-public.sql', import.meta.url), 'utf8'));
}

export async function removeCompactSourceSchema(db) {
  await db.exec(await readFile(new URL('./remove-compact-source-schema.sql', import.meta.url), 'utf8'));
}

export async function applyProofSchema(db, { moveToPublic = true } = {}) {
  await createProofSharedTables(db);
  const files=await buildSchemaRehearsal();
  await db.exec(files['install-rehearsal.sql']);
  if (moveToPublic) {
    await moveCompactTablesToPublic(db);
    await db.exec(`CREATE VIEW public.vendor_active_office_checkins AS
      SELECT * FROM vendor_schema_proof.vendor_active_office_checkins;
      REVOKE ALL ON public.vendor_active_office_checkins FROM PUBLIC, anon, authenticated;`);
    await removeCompactSourceSchema(db);
  }
}

export function createFixtureIdentity(db) {
  const credentials = new Map(), tokens = new Map(), invites = new Map();
  let failWrite=false;
  async function createUser({email=null,phone=null,name,operation=null,role='vendor',password}) {
    const id=randomUUID();
    const app_metadata={role,vendor_platform:role==='vendor',...(operation?{vendor_staff_operation:operation}:{})};
    await db.transaction(async tx=>{
      await tx.query('INSERT INTO public.profiles(id,role,full_name,email) VALUES ($1,$2,$3,$4)',[id,role,name,email]);
      await tx.query('INSERT INTO auth.users(id,email,phone,raw_app_meta_data) VALUES ($1,$2,$3,$4)',[id,email,phone,JSON.stringify(app_metadata)]);
    });
    if(password)setSecret(id,password);
    return {id,email,phone,app_metadata,user_metadata:{full_name:name}};
  }
  async function findUser(column,value) {
    const lookup=column==='email'?'u.email':'u.phone';
    return (await db.query(`SELECT u.id,u.email,u.phone,u.raw_app_meta_data AS app_metadata,
      jsonb_build_object('full_name',p.full_name) AS user_metadata FROM auth.users u
      JOIN public.profiles p ON p.id=u.id WHERE ${lookup}=$1 AND p.active`,[value])).rows[0];
  }
  function setSecret(id,password) {
    const salt=randomUUID();
    credentials.set(id,{salt,hash:scryptSync(password,salt,32)});
  }
  async function createSession(user) {
    const session_id=randomUUID();
    await db.query('INSERT INTO auth.sessions VALUES ($1,$2)',[session_id,user.id]);
    const access_token='fixture.'+Buffer.from(JSON.stringify({session_id,sub:user.id,aal:user.app_metadata.role==='vendor'?'aal1':'aal2'})).toString('base64url')+'.fixture';
    tokens.set(access_token,{user,session_id});
    return {user,session_id,access_token,refresh_token:randomUUID()};
  }
  async function authenticate(column,identity,password) {
    const user=await findUser(column,identity), secret=credentials.get(user?.id);
    if(!secret || !scryptSync(password,secret.salt,32).equals(secret.hash)) throw Error('Invalid fixture credentials');
    return createSession(user);
  }
  async function revoke(token) {
    const active=tokens.get(token);
    if(active) await db.query('DELETE FROM auth.sessions WHERE id=$1',[active.session_id]);
    tokens.delete(token);
  }
  async function ownerGeneration(id) {
    return (await db.query(`SELECT generation FROM public.vendor_memberships
      WHERE role='owner' AND profile_id=$1`,[id])).rows[0]?.generation;
  }
  async function redeemLink(token) {
    const issued=invites.get(token);
    if(!issued)throw Error('Unknown link');
    invites.delete(token);
    if(issued.expiresAt<=Date.now() || issued.generation!==await ownerGeneration(issued.user.id))
      throw Error('Expired link');
    return {...await createSession(issued.user),generation:issued.generation};
  }
  return {
    tokens,createUser,providerWriteFails:()=>{failWrite=true;},
    findByEmail:email=>findUser('email',email),
    findByPhone:phone=>findUser('phone',phone),
    createOwner:(email,name)=>createUser({email,name}),
    async deleteUser(id){
      await db.query('DELETE FROM auth.users WHERE id=$1',[id]);
      await db.query('DELETE FROM public.profiles WHERE id=$1',[id]);
      credentials.delete(id);
    },
    async generateInvitation(email){
      const user=await findUser('email',email);
      if(!user)throw Error('Fixture user missing');
      const token_hash=randomUUID();
      invites.set(token_hash,{user,generation:await ownerGeneration(user.id),expiresAt:Date.now()+3600000});
      return {token_hash};
    },
    verifyInvitation:redeemLink,verifyRecovery:redeemLink,
    revokeInvitationSession:revoke,revokeLoginSession:revoke,
    async setPassword(id,password,operation){
      if(!operation){setSecret(id,password);return;}
      if(failWrite){failWrite=false;throw Error('Fixture provider unavailable');}
      await db.transaction(async tx=>{
        const {rows:[member]}=await tx.query(`SELECT id,generation FROM public.vendor_memberships
          WHERE role='owner' AND profile_id=$1 AND active AND credential_state='reset_pending'
            AND pending_operation_id=$2 FOR UPDATE`,[id,operation]);
        if(!member)throw Error('Fixture recovery superseded');
        const receipt=await tx.query(`UPDATE public.vendor_operations SET owner_recovery_applied_generation=$3
          WHERE id=$1 AND access_member_id=$2 AND auth_action='owner_recovery' AND auth_state='pending'
            AND owner_recovery_applied_generation IS NULL RETURNING id`,[operation,member.id,member.generation]);
        if(!receipt.rows.length)throw Error('Fixture recovery superseded');
        setSecret(id,password);
      });
    },
    login:(email,password)=>authenticate('email',email,password),
    staffLogin:(phone,password)=>authenticate('phone',phone,password),
    async createStaff(phone,name,password,operation){
      const user=await createUser({phone,name,operation});
      setSecret(user.id,password);
      return user;
    },
    async setStaffPassword(id,password,operation){
      if(failWrite){failWrite=false;throw Error('Fixture provider unavailable');}
      await db.query("UPDATE auth.users SET raw_app_meta_data=raw_app_meta_data||jsonb_build_object('vendor_staff_operation',$2::text) WHERE id=$1",[id,operation]);
      setSecret(id,password);
      // Keep native sessions alive so stale application admissions are actually exercised.
    },
  };
}

