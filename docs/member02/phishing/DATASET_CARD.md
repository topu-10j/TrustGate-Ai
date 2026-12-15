# Dataset Card — TrustGate Phishing Detection (Task 10)

**Owner:** Member 02  
**Status:** Documented (Synthetic Offline Curated Corpus — Labeled Explicitly Synthetic)

## 1. Provenance & Licensing
- **Source:** 100% **synthetic, offline-generated and curated dataset** produced by `ai-models/phishing-detection/src/phishing_detection/data/collect.py`.
- **Why Synthetic:** The repository contains no pre-existing phishing dataset, and safety rules prohibit crawling/visiting dangerous live phishing URLs or harvesting real user credentials/emails.
- **License:** Project-internal Apache/MIT-compatible synthetic test/training fixture (`ROOTx / TrustGate AI`).

## 2. Label Policy & Contract Alignment
- Binary classification aligned strictly with `contracts/model-response.schema.json`:
  - `0` = Legitimate / benign text or URL (no phishing finding emitted).
  - `1` = `PHISHING` (credential-harvesting links, lookalike/typosquatted domains, IP-literal URLs, deceptive login/verification lures, URL-encoded obfuscation, suspicious shorteners/redirects).
- No unapproved third category is invented.

## 3. Data Quality, Split Strategy & Leakage Prevention
- **Deduplication:** Exact normalized text deduplication prior to splitting.
- **Domain-Disjoint Splitting:** Every record is tagged with its primary extracted hostname / registrable domain group (`domain_group`). Train (`70%`), Validation (`15%`), and Held-Out Test (`15%`) splits are partitioned by `domain_group` so **no domain appears across multiple splits**, preventing memorization of domain templates.
- **Class Balance:** Balanced synthetic mix with realistic hard negatives (legitimate security alerts, genuine internal workspace URLs, developer URLs with ports/query strings, benign documentation snippets) and hard positives (subtle lookalike domains, mixed benign+phishing prose, obfuscated URLs).

## 4. Limitations
- Synthetic patterns cannot represent all real-world zero-day phishing campaigns, HTML/DOM rendering exploits, or live WHOIS/DNS reputation signals. Metrics on synthetic held-out splits demonstrate pipeline validity and baseline discriminative behavior under the documented distribution only.
