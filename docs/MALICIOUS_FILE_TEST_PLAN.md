# Malicious File Upload Test Plan
- **Objective:** Verify ClamAV detects malicious files.
- **Test Cases:**
  1. Upload EICAR test file -> Expected: Blocked.
  2. Upload 10MB PDF -> Expected: Allowed.
  3. Upload `.exe` disguised as `.pdf` -> Expected: Blocked.
