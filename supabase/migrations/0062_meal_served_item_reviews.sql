-- Align the existing meal item tables with item-by-item reviews.
-- meal_served_items already stores the daily served items.
-- Keep existing rows and add only columns the review flow still needs.

CREATE TABLE IF NOT EXISTS public.meal_served_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meal_date   date NOT NULL,
  shift       text NOT NULL CHECK (shift IN ('morning', 'night')),
  item_name   text NOT NULL,
  sort_order  integer NOT NULL DEFAULT 0,
  created_by  uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.meal_served_items

  ADD COLUMN IF NOT EXISTS meal_date date,
  ADD COLUMN IF NOT EXISTS shift text,
  ADD COLUMN IF NOT EXISTS item_name text,
  ADD COLUMN IF NOT EXISTS sort_order integer DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();

UPDATE public.meal_served_items
SET sort_order = 0
WHERE sort_order IS NULL;

UPDATE public.meal_served_items
SET created_at = now()
WHERE created_at IS NULL;

ALTER TABLE public.meal_served_items
  ALTER COLUMN meal_date SET NOT NULL,
  ALTER COLUMN shift SET NOT NULL,
  ALTER COLUMN item_name SET NOT NULL,
  ALTER COLUMN sort_order SET DEFAULT 0,
  ALTER COLUMN sort_order SET NOT NULL,
  ALTER COLUMN created_at SET DEFAULT now(),
  ALTER COLUMN created_at SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'meal_served_items_shift_check'
  ) THEN
    ALTER TABLE public.meal_served_items
      ADD CONSTRAINT meal_served_items_shift_check
      CHECK (shift IN ('morning', 'night'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'meal_served_items_unique'
  ) THEN
    ALTER TABLE public.meal_served_items
      ADD CONSTRAINT meal_served_items_unique
      UNIQUE (meal_date, shift, item_name);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'meal_served_items_created_by_fkey'
  ) THEN
    ALTER TABLE public.meal_served_items
      ADD CONSTRAINT meal_served_items_created_by_fkey
      FOREIGN KEY (created_by) REFERENCES public.profiles(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_meal_served_items_date_shift
  ON public.meal_served_items (meal_date DESC, shift, sort_order);

CREATE TABLE IF NOT EXISTS public.meal_review_item_ratings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id       uuid NOT NULL REFERENCES public.meal_reviews(id) ON DELETE CASCADE,
  served_item_id  uuid REFERENCES public.meal_served_items(id) ON DELETE SET NULL,
  item_name       text NOT NULL,
  rating          int  NOT NULL CHECK (rating >= 1 AND rating <= 5),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT meal_review_item_ratings_unique UNIQUE (review_id, item_name)
);

ALTER TABLE public.meal_review_item_ratings
  ADD COLUMN IF NOT EXISTS review_id uuid,
  ADD COLUMN IF NOT EXISTS served_item_id uuid,
  ADD COLUMN IF NOT EXISTS item_name text,
  ADD COLUMN IF NOT EXISTS rating int,
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_meal_review_item_ratings_review
  ON public.meal_review_item_ratings (review_id);
