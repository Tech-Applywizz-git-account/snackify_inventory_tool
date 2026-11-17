-- =====================================================================
-- 0059_profiles_meals_blocked.sql
--
-- Add meals_blocked flag to public.profiles
--
-- Apply via Supabase SQL Editor only.
-- DO NOT run with supabase db push against production.
-- =====================================================================


-- ---------------------------------------------------------------
-- Add meals_blocked column to public.profiles
-- ---------------------------------------------------------------
-- Purpose:
--   Lets leadership block meal booking for a specific person without
--   deactivating their account. While true, the person cannot book or
--   skip meals until an admin unblocks them.
--
-- Existing employees remain unblocked by default.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS meals_blocked boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.profiles.meals_blocked IS
  'When true, this user cannot book or skip meals until leadership unblocks them.';
