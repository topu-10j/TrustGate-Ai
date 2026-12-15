# Proposed business model and pricing

Illustrative USD planning assumptions dated 14 December 2026. Prices and
tiers are proposals for discovery and pilots. Actual sales, vendor quotes,
and contracted service levels have not been established.

## Customers and delivery

Start with mid-market organizations of roughly 25–500 employees that need
internal document search or controlled AI chat. Initial buyers are IT and
security teams supporting operations, compliance, finance, and HR. Prioritize
English-first deployments with an identified owner for tenant roles and
retention. Offer hosted SaaS with tenant-scoped administration and the
customer’s approved model provider. Offer customer-managed installation for
organizations that need private network boundaries, customer-managed keys,
or direct control of PostgreSQL and the approved provider.

| Proposed offer | Price | Monthly allowance and scope |
| --- | ---: | --- |
| Pilot SaaS | $299/month | 20,000 inspected chat requests, one workspace, email support and guided onboarding |
| Team SaaS | $899/month | 100,000 inspected chat requests, one workspace, priority email response and retention configuration |
| Single-tenant SaaS | From $2,600/month | 300,000 inspected chat requests, separate deployment, agreed network boundaries and deployment-specific support |
| Customer-managed | From $18,000/year plus $3,000–$8,000 onboarding | One installation, licensed updates and support. Customer pays infrastructure and inference. |

An inspected chat request is one submitted turn admitted to inspection. A
turn can invoke multiple stages. Exempt rejected transport requests and
internal retries from billing. Hosted tiers assume customer-provided inference
credentials. Any managed inference costs or extra capacity require a
separately agreed budget. Workspace count, document storage, import throughput,
and contractual support terms require customer-specific sizing. SaaS launch
depends on secure provisioning and operational readiness.

## Cost and capacity assumptions

| Pilot planning item | Monthly estimate | Assumption |
| --- | ---: | --- |
| Backend and initial CPU services | $60 | Two $30 budgeted compute allocations for backend, Vault, and small CPU services |
| PostgreSQL | $45 | One managed database budget, with no high-availability replica priced |
| Encrypted backups | $15 | Modest snapshots and backup storage; size varies with corpus and backup lifecycle |
| Monitoring and egress | $30 | Light logs, metrics, and transfer; usage-dependent |
| Total infrastructure | $150 | Shared pilot budget prior to support, tax, compliance and generation |

These are illustrative allocations. Provider regions, storage, availability
and private networking materially affect quotes. [AWS Lightsail public pricing](https://aws.amazon.com/lightsail/pricing/).

For a generation-cost sensitivity check, assume each completed turn uses
1,500 uncached input tokens and 400 output tokens, with one generation per
turn and no retries. At the example published GPT-5.4 mini rates of $0.75
per million input tokens and $4.50 per million output tokens, a turn costs
$0.002925. At 20,000, 100,000, and 300,000 completed turns the corresponding
estimates are $58.50, $292.50, and $877.50. Document embeddings, reranking,
tool calls, retries, and longer RAG context require separate budgets.
[Published model pricing](https://developers.openai.com/api/docs/models/gpt-5.4-mini?site_locale=en).

As an initial CPU sizing scenario, five chat turns per second, four model
calls per turn, and 30 ms of CPU time per model call consume 0.6 CPU cores
on average before the database, generation, and Vault workers. A fivefold
burst would consume three cores under the same assumptions. This is a sizing
calculation. Throughput across all five models remains unmeasured. Load test
the combined stages, account for shared PostgreSQL connection limits, and
separate Vault workers from latency-sensitive chat. Retention and per-tenant
rate limits reduce resource pressure but require real storage and latency
monitoring. No margin or uptime target follows from the assumptions above.

## Commercial limits and validation

The initial value proposition is private, scoped enterprise RAG with a
clear review path and deployable custom detection. A credible paid pilot
requires a customer-approved generation provider, live mandatory engines,
load and restore checks, platform provisioning controls, incident handling,
and evidence for customer-specific residency and deletion obligations.
English-only V4 is supplemental. Estimate human review volume and support
effort from pilot telemetry before promising response times or finalizing
seat, usage, or overage pricing. Deployments may also require an external
immutable audit sink, a backup retention policy, and customer-approved Slack
credentials and access scopes. [Integration status](MEMBER02_BACKEND_HANDOVER.md),
[retention runbook](data-retention.md).
