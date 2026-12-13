# Enterprise AI security comparison

Reviewed 14 December 2026. The comparison covers the documented product
surfaces named below. Cloud platform authorization, gateway administration,
and the application’s own document authorization have different boundaries.
Where public material establishes only one boundary, confirm the other in
the buyer’s deployment. Vendor editions, regions, and preview terms can
affect availability.

| Capability | TrustGate AI | AWS Bedrock Guardrails | Microsoft Foundry and Azure AI | Palo Alto Networks Prisma AIRS |
| --- | --- | --- | --- | --- |
| Prompt injection and jailbreak | Deterministic controls and supplemental English V4. Uncertain results can be sent for policy review. | Prompt attack filters cover prompt injection and jailbreak attempts. | Prompt Shields cover user prompt and indirect document attacks. Check the deployment configuration for document protection. | API Intercept scans application input/output for prompt injection and other configured threats. |
| DLP | Deterministic masking before external generation and a mandatory DLP model for applicable combined-inspection stages. | Sensitive information filters can block or mask supported entities and pattern matches. | Azure Language provides separate PII detection and redaction. Verify how it is composed with Foundry guardrails. | API Intercept documents data leakage detection and protection, including policy-based redaction capabilities. |
| RBAC and tenant isolation | Session-bound membership, tenant-specific roles and scopes, and PostgreSQL schema isolation. Provisioning uses the operator path. | AWS IAM controls access to Bedrock resources. Buyers must verify application tenant boundaries and resource policy design. | Azure resource roles protect service access. Azure AI Search documents separate document permission controls. Verify feature availability and isolation design. | Application profiles and API keys appear in API Intercept documentation. Confirm that administrative tenancy and end-user access boundaries meet the buyer’s needs. |
| Secure RAG | Scan before indexing, tenant- and document-scope authorization before retrieval, and mandatory retrieval inspection when combined AI is enabled. | Contextual grounding checks evaluate groundedness and relevance against references and queries supplied by the caller. Design and verify retrieval authorization separately. | Document Prompt Shields and Azure AI Search document permissions address different controls. Validate identity propagation and the chosen index permission model. | Runtime security documentation lists contextual grounding capabilities. Verify document-level authorization in the application’s retrieval layer. |
| Custom detection models | Custom-trained CPU-based Member 01 V4 plus versioned adapters. Validate each teammate service before enabling its deployment claim. | Managed detectors and configurable policies such as custom regex. Buyer-supplied trained classifiers within Guardrails are unverified here. | Configurable guardrails and separate Azure services. Buyer-supplied trained classifiers inside Prompt Shields are unverified here. | Configurable security profiles. Buyer-supplied trained classifiers inside API Intercept are unverified here. |
| Audit and operations | Tenant-scoped action logs and incidents. Default audit retention is 90 days and configurable. | Optional invocation logging can deliver to CloudWatch Logs or S3 and can include model input or output. Review logging settings before using sensitive workloads. | Confirm guardrail telemetry, retention, and prompt logging for the selected Azure deployment and subscription. | API Intercept scan logs provide visibility into inspected transactions and policy outcomes. Review available log forwarding and retention options. |
| Deployment | Backend, PostgreSQL, Vault workers, and trusted model services can be privately deployed. Verify any configured external generation provider separately. | AWS-managed Guardrails. | Azure-managed services across the selected Foundry, Language and Search deployment. | Managed API integration and separate network-intercept deployment options, including private/cloud network environments. Verify which features apply to each mode. |

- TrustGate repository evidence and integration status. [Shared contract](shared-api-contract.md), [architecture](architecture-uml.md), [Member 02 handover](MEMBER02_BACKEND_HANDOVER.md), [V4 benchmark](../security-engine/member01_model/BENCHMARK_V4.md).
- AWS documentation. [Prompt attack filters](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-prompt-attack.html), [sensitive information filters](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-sensitive-filters.html), [contextual grounding](https://docs.aws.amazon.com/bedrock/latest/userguide/guardrails-contextual-grounding-check.html), [IAM](https://docs.aws.amazon.com/bedrock/latest/userguide/security-iam.html), [invocation logging](https://docs.aws.amazon.com/bedrock/latest/userguide/model-invocation-logging.html).
- Microsoft documentation. [Prompt Shields](https://learn.microsoft.com/en-us/azure/ai-services/content-safety/concepts/jailbreak-detection), [guardrails setup](https://learn.microsoft.com/en-us/azure/ai-foundry/guardrails/how-to-create-guardrails?view=foundry), [PII detection](https://learn.microsoft.com/en-us/azure/ai-services/language-service/personally-identifiable-information/quickstart), [document-level access](https://learn.microsoft.com/en-us/azure/search/search-document-level-access-overview).
- Palo Alto Networks documentation. [API Intercept](https://docs.paloaltonetworks.com/prisma-airs/ai-runtime-security/airs-api), [runtime security overview](https://docs.paloaltonetworks.com/prisma-airs/ai-runtime-security/airs-vm-firewall/ai-runtime-security-overview), [scan logs](https://docs.paloaltonetworks.com/prisma-airs/ai-runtime-security/airs-api/ai-runtime-security-intercept-scan-logs).

TrustGate’s proposed differentiation is combining tenant-aware document
authorization, verified Vault workflows, deterministic policy, and pluggable
inspection in one deployable application. Evaluate this with representative
English hard negatives, scoped RAG and deletion workflows, combined-model
outages, and metadata logging policies. V4’s 36-sample fresh holdout and
23.81% benign false-positive rate on the common English regression benchmark
support supplemental use. Five-service live readiness, total cost, incident
operations, and compliance evidence still require validation in the target
deployment.
