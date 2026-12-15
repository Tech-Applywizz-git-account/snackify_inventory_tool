-- Single-use guest invite JTIs.
CREATE TABLE IF NOT EXISTS public.guest_invite_redemptions (
  jti text PRIMARY KEY,
  issued_by uuid,
  redeemed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guest_invite_redemptions_redeemed_at
  ON public.guest_invite_redemptions (redeemed_at);
