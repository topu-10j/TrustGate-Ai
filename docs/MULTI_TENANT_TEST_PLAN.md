# Multi-Tenant Isolation Test Plan
- **Objective:** Ensure Tenant A cannot access Tenant B's data.
- **Test Cases:**
  1. Login as Tenant A, try to fetch Tenant B's document ID via API. -> Expected: 403 Forbidden.
  2. Database query test: Ensure `tenant_id` row-level security is active.
