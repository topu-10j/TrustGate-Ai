-- Run as trustgate_admin in database trustgate before the first migration.
BEGIN;
DO $roles$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['trustgate_migrator', 'trustgate_app', 'trustgate_retention', 'trustgate_threat_intel']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('CREATE ROLE %I LOGIN', role_name);
    END IF;
  END LOOP;
END;
$roles$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT, CREATE ON DATABASE trustgate TO trustgate_migrator;
GRANT USAGE, CREATE ON SCHEMA public TO trustgate_migrator;
COMMIT;
