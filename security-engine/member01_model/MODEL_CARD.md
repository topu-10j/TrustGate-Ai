# Member 01 model card

## Version 4 · English candidate

**Model** `injection_jailbreak` · `member01-tfidf-v4`  
**Architecture** Character TF-IDF with 8,006 features, a binary attack
SVM, and an attack-subtype SVM. Both heads were trained locally from
scratch and Platt-calibrated on a separate partition. The artifact is
527,697 bytes. It uses no pretrained embeddings.

**Data.** 355 English examples, including 58 screened public training
rows and 36 fresh holdout rows. See [provenance](DATASET.md).

**Measured behavior.** Fresh accuracy was 91.67%, macro F1 91.77%,
binary recall 95.83%, FPR 8.33%, and FNR 4.17%. Review was 11.11% and
warm p95 was .358 ms. On the common English regression set, FPR was
23.81%, versus V3's 4.76%. The classifier trades some false alarms
for fewer missed attacks. [Full benchmark](BENCHMARK_V4.md)

**Deployment.** Additional detection signal only. Preserve independent
deterministic denials and treat REVIEW and 503 as explicit policy inputs.
This artifact is unsuitable for standalone blocking or authorization.
V4 routes unsupported or uncertain text to review using a conservative
script and English vocabulary check. This check is neither a validated
language identification model nor evidence of capability on other languages.
Use an authentic out-of-band SHA-256 pin and a read-only artifact directory.

## Version 3 candidate

**Model** `injection_jailbreak` · `member01-tfidf-v3`  
**Owner** Team ROOTx, Member 01  
**Architecture** A two-head linear SVM trained from scratch on word
and character TF-IDF and multilingual contextual features. Each head
uses Platt calibration. Head one scores benign versus attack. Head two
distinguishes injection from jailbreak conditional on attack. The model
uses only CPU standard-library dependencies.

**Performance.** On the common V2 regression set, V3 reached 92.90%
accuracy, 92.96% macro F1, 6.48% benign FPR and 5.09% binary FNR. On
the 108-row fresh holdout it reached 73.15% accuracy, 73.36% macro F1,
19.44% benign FPR and 20.83% binary FNR. Review was 27.78% and warm
CPU p95 was .430 ms. [Full benchmark](BENCHMARK_V3.md)

**Readiness.** Suitable for offline evaluation or as an additional
signal. Standalone blocking and standalone authorization are outside the
validated use. Preserve independent deterministic denials and route
`review`, unavailable responses, and missing dispositions through policy.
Calibrated probabilities do not imply production guarantees.

**Trust and privacy.** Artifacts are data-only JSON. The loader checks
the manifest, digest file and feature configuration and supports
an independently provided digest pin. The adapter suppresses request
logs and keeps the shared JSON body stable. The input content limit
is 1,000 characters.

## Version 2 candidate

**Model** `injection_jailbreak` · `member01-tfidf-v2`  
**Owner** Team ROOTx, Member 01  
**Architecture** Combined word/character TF-IDF, squared-hinge linear SVM,
and one-vs-rest Platt calibration. The artifact is 1,248,632 bytes.
Training uses the CPU and Python's standard library.

**Intended use.** Provide a secondary signal for English, Bangla,
Romanized Bangla, and English–Bangla code-switching in TrustGate. The
artifact is unsuitable for standalone blocking. Preserve deterministic
controls and use the explicit review disposition in the policy layer.

**Data and metrics.** The corpus has 1,056 synthetic prompts, including a
324-row final holdout. Fresh test accuracy was 80.2%, macro F1 was .802,
injection recall was 71.3%, jailbreak recall was 83.3%, and benign FPR was
13.9%. On the unchanged v1 holdout, FPR fell from 45.8% to 8.3%, while
binary attack FNR rose from 10.4% to 25.0%. See [DATASET.md](DATASET.md)
and [BENCHMARK_V2.md](BENCHMARK_V2.md).

**Output and integrity.** The JSON risk score is the rounded combined
calibrated attack score. The disposition identifies low-confidence,
near-threshold and out-of-vocabulary inputs for policy review. Reported
probabilities are calibrated on synthetic data and can drift on live
traffic. Use an independently pinned SHA-256 digest. The adapter returns
503 for artifact loading failure.

## Version 1 regression baseline

**Model** `injection_jailbreak` · `member01-tfidf-v1`  
**Owner** Team ROOTx, Member 01  
**Implementation** Supervised multinomial naive Bayes fitted from scratch
on sparse word unigram and bigram TF-IDF. The fitting pipeline also evaluated
character TF-IDF and multinomial logistic regression. Training and inference
use the CPU and the Python standard library.

**Intended use.** Score short English, Bangla, Romanized Bangla, and code-switched
text as one signal for the future TrustGate orchestrator. The deterministic
scanner remains an independent control. Keep high-impact authorization and
blocking decisions outside this model.

**Output.** The integer risk score is 100 times the model's combined attack
probability, rounded. A finding is emitted when an attack class has the highest
score. The finding's confidence is that class's model probability. These
scores have no calibration guarantee. The classifier assigns one primary class
and supplies no evidence spans.

**Evaluation.** The validation-selected model reached 70.8% accuracy and
0.703 macro F1 over 72 held-out synthetic examples. Attack false positives
were 45.8% and false negatives were 10.4%. Bangla macro F1 was 0.554.
The high false-positive rate makes the current artifact unsuitable as a
standalone blocking gate. See [BENCHMARK.md](BENCHMARK.md) for the full results.

**Known limitations.** The small synthetic corpus shares an authoring process
across all splits. It has limited coverage of dialects, unseen spelling,
obfuscation, long context, real traffic, and attack families. Inputs are limited
to 1,000 characters. The artifact has a checksum and uses data-only JSON.
Deploy it from an access-controlled directory because the checksum does not
authenticate a manifest replaced alongside the model.
