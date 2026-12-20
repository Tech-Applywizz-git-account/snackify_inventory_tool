-- EXACT FUNCTION EXTRACT FROM PREPARED 0070. FOR REVIEW, NOT A NEW MIGRATION.
-- Do not apply this alone to the current pre-feature database.
-- It depends on vendor staff provisioning tables created by the full package.
-- The full 0070 already installs this function, trigger and its function grants.
-- When the approved package is applied, do not run this extract separately.
-- No SQL in this file was executed against production by the agent.

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  email_value text := lower(coalesce(NEW.email, ''));
  domain_value text := split_part(email_value, '@', 2);
  name_value text := nullif(trim(coalesce(NEW.raw_user_meta_data->>'full_name', '')), '');
  role_value public.profiles.role%TYPE := 'staff';
  trusted_vendor boolean := coalesce(NEW.raw_app_meta_data->>'role', '') = 'vendor';
  platform_identity boolean := coalesce(NEW.raw_app_meta_data->>'vendor_platform', '') = 'true';
  staff_operation text := NEW.raw_app_meta_data->>'vendor_staff_operation';
  gmail_count integer;
BEGIN
  IF platform_identity AND NOT trusted_vendor THEN
    RAISE EXCEPTION 'FORBIDDEN: Dedicated vendor identity required' USING ERRCODE = '42501';
  END IF;

  IF platform_identity AND staff_operation IS NOT NULL THEN
    IF email_value <> '' OR NOT EXISTS (
      SELECT 1 FROM public.vendor_staff_operations
      WHERE id::text = staff_operation AND kind = 'create' AND status = 'pending'
        AND staff_id IS NULL AND input->>'phone_e164' = '+' || ltrim(NEW.phone, '+')
    ) THEN
      RAISE EXCEPTION 'FORBIDDEN: Reserved staff provisioning required' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.profiles(id, full_name, email, role, active)
    VALUES (NEW.id, name_value, NULL, 'vendor', false);
    RETURN NEW;
  END IF;

  IF trusted_vendor THEN
    IF email_value = '' THEN
      RAISE EXCEPTION 'FORBIDDEN: Vendor owner email required' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.profiles
      WHERE (id = NEW.id AND role::text <> 'vendor')
         OR (id <> NEW.id AND lower(email) = email_value)
    ) THEN
      RAISE EXCEPTION 'IDENTITY_CONFLICT: Ask an administrator to resolve the existing account'
        USING ERRCODE = '23505';
    END IF;
    role_value := 'vendor';
  ELSE
    IF domain_value = 'gmail.com' THEN
      -- Serialise competing ordinary Gmail signups before checking the allowance.
      -- Real multi-connection verification is still a deployment acceptance gate.
      PERFORM pg_catalog.pg_advisory_xact_lock(720301, 2);
      SELECT count(*) INTO gmail_count FROM public.profiles
      WHERE lower(email) LIKE '%@gmail.com' AND role::text IS DISTINCT FROM 'vendor';
      IF gmail_count >= 3 THEN
        RAISE EXCEPTION 'Gmail signup limit reached. Maximum allowed Gmail accounts: 3'
          USING ERRCODE = '42501';
      END IF;
    ELSIF domain_value <> 'applywizz.ai' THEN
      RAISE EXCEPTION 'Signups restricted to @applywizz.ai or approved Gmail accounts'
        USING ERRCODE = '42501';
    END IF;
    IF email_value = 'ramakrishna@applywizz.ai' THEN
      role_value := 'leadership';
    END IF;
    IF EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.id AND role::text = 'vendor') THEN
      RAISE EXCEPTION 'IDENTITY_CONFLICT: Ask an administrator to resolve the existing account'
        USING ERRCODE = '23505';
    END IF;
  END IF;

  INSERT INTO public.profiles(id, full_name, role, email, active)
  VALUES (NEW.id, coalesce(name_value, split_part(email_value, '@', 1), email_value),
    role_value, email_value, NOT (trusted_vendor AND platform_identity))
  ON CONFLICT (id) DO UPDATE SET
    full_name = coalesce(profiles.full_name, excluded.full_name),
    email = coalesce(profiles.email, excluded.email);
  -- Existing roles and active status are deliberately never overwritten.
  RETURN NEW;
END;
$$;
