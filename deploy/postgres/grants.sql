-- Run as the database administrator after migration and tenant provisioning.
BEGIN;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE trustgate TO trustgate_migrator, trustgate_app, trustgate_retention;
GRANT CREATE ON DATABASE trustgate TO trustgate_migrator;
GRANT USAGE, CREATE ON SCHEMA public TO trustgate_migrator;
REVOKE CREATE ON DATABASE trustgate FROM trustgate_app, trustgate_retention;
GRANT SELECT ON public.trustgate_organizations TO trustgate_app, trustgate_retention;
GRANT SELECT, INSERT, DELETE ON public.trustgate_session_routes TO trustgate_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trustgate_rate_limits TO trustgate_app;

DO $grants$
DECLARE tenant_schema text;
BEGIN
  FOR tenant_schema IN
    SELECT nspname FROM pg_namespace
    WHERE nspname = 'public' OR nspname ~ '^trustgate_org_[a-z][a-z0-9_]{0,29}$'
  LOOP
    EXECUTE format('REVOKE CREATE ON SCHEMA %I FROM trustgate_app, trustgate_retention', tenant_schema);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO trustgate_app, trustgate_retention', tenant_schema);
    EXECUTE format('GRANT SELECT ON %I.trustgate_database_version TO trustgate_app', tenant_schema);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %1$I.trustgate_accounts, %1$I.trustgate_roles,
      %1$I.trustgate_incidents, %1$I.trustgate_chat_limits, %1$I.trustgate_workspace_profile,
      %1$I.trustgate_model_activity TO trustgate_app', tenant_schema);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I.trustgate_siem_outbox TO trustgate_app', tenant_schema);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %1$I.trustgate_vault_documents,
      %1$I.trustgate_sessions, %1$I.trustgate_mfa TO trustgate_app', tenant_schema);
    EXECUTE format('GRANT SELECT, INSERT, DELETE ON %1$I.trustgate_slack_imports, %1$I.trustgate_document_scopes,
      %1$I.trustgate_account_scopes, %1$I.trustgate_chat_history TO trustgate_app', tenant_schema);
    EXECUTE format('GRANT SELECT, INSERT ON %1$I.trustgate_audit_events, %1$I.trustgate_vault_chunks,
      %1$I.trustgate_deleted_slack_sources TO trustgate_app', tenant_schema);
    EXECUTE format('GRANT USAGE ON SEQUENCE %1$I.trustgate_audit_events_id_seq,
      %1$I.trustgate_incidents_id_seq TO trustgate_app', tenant_schema);
    EXECUTE format('REVOKE SELECT ON %1$I.trustgate_chat_history,
      %1$I.trustgate_audit_events FROM trustgate_retention', tenant_schema);
    EXECUTE format('GRANT SELECT (id, created_at), DELETE ON %1$I.trustgate_chat_history TO trustgate_retention', tenant_schema);
    EXECUTE format('GRANT SELECT (id, occurred_at), DELETE ON %1$I.trustgate_audit_events TO trustgate_retention', tenant_schema);
  END LOOP;
END;
$grants$;
COMMIT;
