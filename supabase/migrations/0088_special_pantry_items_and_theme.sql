-- 0088_special_pantry_items_and_theme.sql
-- Single migration (no ALTER TABLE on existing tables):
-- 1. cafeteria_item_specials: special-occasion schedule, per-user limits, and round reset timestamp
-- 2. cafeteria_item_claims: per-user booking claims for exact quota enforcement
-- 3. app_settings: company-wide UI theme configuration

CREATE TABLE IF NOT EXISTS public.cafeteria_item_specials (
  cafeteria_item_id uuid PRIMARY KEY REFERENCES public.cafeteria_items(id) ON DELETE CASCADE,
  is_special_occasion boolean NOT NULL DEFAULT false,
  occasion_tag text,
  available_from timestamptz,
  available_until timestamptz,
  max_per_user integer CHECK (max_per_user IS NULL OR max_per_user > 0),
  limit_window text NOT NULL DEFAULT 'campaign' CHECK (limit_window IN ('campaign', 'daily', 'weekly')),
  quota_reset_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cafeteria_item_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cafeteria_item_id uuid NOT NULL REFERENCES public.cafeteria_items(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  request_id uuid REFERENCES public.requests(id) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released')),
  claimed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cafeteria_item_claims_lookup
  ON public.cafeteria_item_claims (cafeteria_item_id, user_id, status, claimed_at DESC);

CREATE INDEX IF NOT EXISTS idx_cafeteria_item_claims_request
  ON public.cafeteria_item_claims (request_id);

CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (key, value)
VALUES ('ui_theme', '{"theme": "christmas"}'::jsonb)
ON CONFLICT (key) DO NOTHING;
