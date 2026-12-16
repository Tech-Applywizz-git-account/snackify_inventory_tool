-- =====================================================================
-- Add print_status + printed_at to public.requests for print-agent API
-- polling (/api/print/pending, /api/print/claim, /api/print/ack).
-- Marks historical non-today pending requests as printed so enabling the
-- API polling agent does not reprint old backlog items.
-- =====================================================================

ALTER TABLE public.requests
  ADD COLUMN IF NOT EXISTS print_status text,
  ADD COLUMN IF NOT EXISTS printed_at timestamptz;

UPDATE public.requests
SET
  print_status = 'printed',
  printed_at = COALESCE(printed_at, updated_at, created_at, now())
WHERE print_status IS NULL
  AND created_at < date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata';
