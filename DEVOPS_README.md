# TrustGate-AI: DevOps & Infrastructure Guide

## Overview
This document outlines the staging and production deployment process.

## Architecture
- **Frontend:** React/Vite built into Nginx (Port 8443 mapped to 443)
- **Backend:** Node.js API (Port 3000)
- **Database:** PostgreSQL with pgvector (Port 5432)
- **Worker:** Vault Worker for ClamAV scanning
- **Reverse Proxy:** Nginx with SSL

## Staging Deployment
To run the staging environment locally:
1. Set the database password: `export PGPASSWORD="your_secure_password"`
2. Start the containers: `docker compose -f docker-compose.staging.yml up -d`
3. Access the app at: `https://localhost:8443`

## CI/CD & Security
- **CI/CD:** GitHub Actions pipeline runs on every push to `main` or `devops/member4` (see `.github/workflows/ci.yml`).
- **Secrets:** Managed via `.env` (not committed). Example in `.env.example`.
- **Backups:** Automated scripts available in `scripts/backup-db.sh`.
- **Monitoring:** Custom script in `scripts/monitor.sh`.

## Accounts (Staging)
- **Admin:** admin@trustgate.example
- **Employee:** employee@trustgate.example
- **Intern:** intern@trustgate.example
*(Passwords are rotated and must be requested from the DevOps team).*