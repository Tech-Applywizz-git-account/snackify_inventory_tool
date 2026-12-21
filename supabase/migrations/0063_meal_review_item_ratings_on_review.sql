-- Store item-by-item ratings on meal_reviews so each review is one row.
-- Copy any existing meal_review_item_ratings rows, then drop that table.

ALTER TABLE public.meal_reviews
  ADD COLUMN IF NOT EXISTS item_ratings jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'meal_review_item_ratings'
  ) THEN
    UPDATE public.meal_reviews AS review
    SET item_ratings = COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'served_item_id', rating.served_item_id,
          'item_name', rating.item_name,
          'rating', rating.rating
        )
        ORDER BY rating.created_at, rating.item_name
      )
      FROM public.meal_review_item_ratings AS rating
      WHERE rating.review_id = review.id
    ), '[]'::jsonb)
    WHERE review.item_ratings = '[]'::jsonb;

    DROP TABLE public.meal_review_item_ratings;
  END IF;
END $$;
