# Missing evidence

These items were not present in the exact PR #27 workflow's downloadable
artifacts or the accessible local evidence files. They are not fabricated.

## Trivy reports

Requested: 12 Trivy JSON reports. Available from exact Actions run
51836986333: 7 actual Trivy JSON reports (six image reports and one dependency
report). Missing: 5 Trivy JSON reports. The six accompanying `provenance-*.json`
files are image provenance and do not count as Trivy reports.

## Standalone model integration logs

Requested: five standalone model integration test logs. Missing: 5/5.

| Model | Standalone integration log |
| --- | --- |
| `injection_jailbreak` | MISSING |
| `dlp` | MISSING |
| `document_rag` | MISSING |
| `phishing` | MISSING |
| `behavioral` | MISSING |

The exact Actions run contains related phishing advisory, behavioral advisory,
and combined Python contract/V4 inference test logs, but no five separate
per-model integration log files or artifacts. Those related test logs are
included under `logs/model-related/` and are not substitutes for the missing
integration logs.
