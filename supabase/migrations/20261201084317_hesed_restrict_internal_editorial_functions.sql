-- Restrict service-role connector routines to service_role only.
REVOKE EXECUTE ON FUNCTION public.aurora_connector_ingest_editorial_document(jsonb)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.aurora_connector_ingest_editorial_document(jsonb)
TO service_role;

REVOKE EXECUTE ON FUNCTION public.aurora_run_editorial_connector_ingest_for_job(bigint, text)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.aurora_run_editorial_connector_ingest_for_job(bigint, text)
TO service_role;

REVOKE EXECUTE ON FUNCTION public.aurora_run_editorial_ingest_dry_run(bigint, text)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.aurora_run_editorial_ingest_dry_run(bigint, text)
TO service_role;

REVOKE EXECUTE ON FUNCTION public.aurora_ingest_exercise_series_editorial_internal(jsonb)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.aurora_ingest_exercise_series_editorial_internal(jsonb)
TO service_role;

-- One-off repair for a historical job: database owner only.
REVOKE EXECUTE ON FUNCTION public.aurora_repair_job_233_section3()
FROM PUBLIC, anon, authenticated, service_role;
