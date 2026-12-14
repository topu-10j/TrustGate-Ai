-- Runtime grants for trustgate_app (must run after postgres:migrate)
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO trustgate_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO trustgate_app;
ALTER DEFAULT PRIVILEGES FOR ROLE trustgate_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO trustgate_app;
ALTER DEFAULT PRIVILEGES FOR ROLE trustgate_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO trustgate_app;
