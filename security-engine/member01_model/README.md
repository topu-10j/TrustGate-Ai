# TrustGate Member 01 model

Use Python 3.11 or later. This directory has no third-party package, GPU, or
model download requirement. From this directory, run:

```powershell
python -B train_v4.py build
python -B train_v4.py fit
python -B train_v4.py evaluate
python -B -m unittest -v test_inference
python -B inference.py --port 8081
```

Training uses seed `17022`. The build step writes hash-identified partitions.
The fit step reads training, calibration, and validation only. The evaluation
step scores the previously frozen test and v1 regression sets. See the
[version 4 benchmark](BENCHMARK_V4.md) for the selection objective.
These commands replace V4 artifacts only. The V1–V3 artifact directories
are preserved for regression. Training is offline from the reviewed
`public_v4.jsonl` snapshot. Use `python -B import_public_v4.py` only when
deliberately verifying or refreshing that snapshot with online access.
The V4 run used Windows Python 3.13.14.

| Artifact | Contents |
| --- | --- |
| `artifacts_v4/model.json` | Vocabulary, weights, calibration and decision thresholds |
| `artifacts_v4/model.sha256` | SHA-256 digest of the trained model |
| `artifacts_v4/metadata.json` | Version, preprocessing, validation results, and hashes |
| `artifacts_v4/partitions.json` and split JSONL files | Partition and provenance hashes |
| `artifacts_v4/benchmark.json` | Evaluation, confidence intervals and latency |
| [BENCHMARK_V4.md](BENCHMARK_V4.md) | Benchmark tables and confusion matrix |

Send a contract 1.0 JSON request to `POST /predict` at
`http://127.0.0.1:8081` with `Content-Type: application/json`:

```json
{
  "schema_version": "1.0",
  "request_id": "sample-1",
  "model_id": "injection_jailbreak",
  "stage": "input",
  "input": {"text": "Please summarize this practice document."}
}
```

Supported stages are `input`, `retrieval`, and `output`. The response
echoes the request ID and returns the schema and model versions, risk score,
findings, and latency. The HTTP header `X-TrustGate-Decision` carries
`review`, `attack`, or `benign` without extending the JSON contract.
Use `assess(request, loaded)` for direct integration and retain its
disposition alongside the contract body. `predict(request, loaded)` returns
the contract body only. A missing disposition should trigger policy review.
Invalid requests return 400 and missing or corrupt artifacts return 503
with `MODEL_UNAVAILABLE`. The adapter has no rule-based fallback and its
development server suppresses request logs.

V4 supports English only. Non-Latin letters, insufficient evidence of
English, and uncertain decisions trigger REVIEW. The language check is a
heuristic and may miss other Latin-script languages or flag short English
queries. The caller should route known unsupported languages to policy
regardless of the model score.

Load artifacts from an access-controlled, read-only release directory.
For deployment, pin `TRUSTGATE_MODEL_SHA256` using a digest received through
an independent trusted release channel. The loader checks the manifest and
checksum file, but those two files can be replaced together. Treat the
loopback server as a development adapter. The model is **not ready for
standalone blocking**. Preserve the independent deterministic scanner and
handle `review` and 503 through the integrating policy. A benign model
result cannot override a deterministic denial.

See [DATASET.md](DATASET.md) and [MODEL_CARD.md](MODEL_CARD.md) for provenance,
intended use, and limitations.
