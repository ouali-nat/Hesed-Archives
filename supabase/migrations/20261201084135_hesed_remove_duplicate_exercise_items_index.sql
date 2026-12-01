-- Retain the unique-constraint index; remove the identical standalone duplicate.
DROP INDEX IF EXISTS public.ux_aurore_exercice_items_job_position;
