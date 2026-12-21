-- Allow skipped item ratings. Unrated items are stored as 0.

ALTER TABLE public.meal_reviews
  DROP CONSTRAINT IF EXISTS meal_reviews_rating_check;

ALTER TABLE public.meal_reviews
  ADD CONSTRAINT meal_reviews_rating_check CHECK (rating >= 0 AND rating <= 5);
