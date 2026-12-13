# TrustGate architecture and UML

These Mermaid sources describe the implemented integration boundaries.
Dashed links for optional services do not imply staging availability.

## Architecture

```mermaid
flowchart LR
  Browser -->|HTTPS and session cookie| API[Node backend]
  API --> Directory[Session route directory]
  API --> Tenant[Tenant PostgreSQL schema]
  API --> Rules[Deterministic scanner]
  Rules --> Orchestrator[Combined inspection]
  Orchestrator --> V4[Local English V4]
  Orchestrator -.-> Phishing[Phishing]
  Orchestrator -.-> Behavior[Behavioral]
  Orchestrator -.-> DLP[DLP]
  Orchestrator -.-> DocRAG[Document and RAG]
  API -.->|Authorized and masked input| Provider[Optional cloud provider]
  Worker[Vault worker] --> Tenant
  Worker --> Antivirus[Defender or ClamAV]
  Worker --> Orchestrator
  Retention[Scheduled retention job] --> Tenant
```

## Use cases

```mermaid
flowchart LR
  User[Authenticated member] --> SignIn((Sign in and MFA))
  User --> Switch((Switch authorized workspace))
  User --> Chat((General or secure chat))
  User --> History((Read and delete own history))
  Admin[Tenant Admin] --> Manage((Manage current workspace members))
  Admin --> Vault((Upload, archive and purge documents))
  Admin --> Audit((Review audit and incident metadata))
  Operator[Platform operator] --> Provision((Provision organization through CLI))
  Operator --> Schedule((Schedule retention job))
```

## Class view

```mermaid
classDiagram
  class HttpServer {
    authenticate()
    requirePermission()
    inspectModels()
  }
  class AccessAdmin {
    updateWorkspace()
    updateUser()
    deleteArchivedDocument()
  }
  class SessionStore {
    create()
    get()
    delete()
  }
  class MfaStore {
    status()
    verify()
    revoke()
  }
  class HistoryStore {
    save()
    list()
    remove()
  }
  class ModelOrchestrator {
    inspect()
    health()
    configuration()
  }
  class ModelAdapter {
    request()
    validateResponse()
  }
  HttpServer --> AccessAdmin
  HttpServer --> SessionStore
  HttpServer --> MfaStore
  HttpServer --> HistoryStore
  HttpServer --> ModelOrchestrator
  ModelOrchestrator "1" --> "*" ModelAdapter
```

## Secure chat sequence

```mermaid
sequenceDiagram
  participant U as Browser
  participant A as API
  participant D as Tenant DB
  participant S as Deterministic scanner
  participant M as Model orchestrator
  participant P as Approved provider
  U->>A: POST /api/chat with session
  A->>D: Revalidate tenant membership and RBAC
  A->>S: Check input and mask
  A->>M: Inspect accepted text and server activity
  opt Enterprise retrieval
    A->>D: Select clean, authorized sources
    A->>S: Screen excerpts
    A->>M: Inspect excerpts and apply DLP
  end
  alt Mandatory inspection unresolved
    A-->>U: 409 REVIEW or 503 unavailable
  else Authorized generation
    A->>P: Masked input and approved excerpts when enabled
    P-->>A: Candidate output
    A->>S: Check output
    A->>M: Inspect and mask output
    A-->>U: Safe answer, citations and security summary
  end
```

## Deployment

```mermaid
flowchart TB
  Web[Browser] -->|TLS| Proxy[Approved HTTPS reverse proxy]
  subgraph Runtime host
    Proxy --> API[API runtime identity]
    API -->|Literal loopback| Models[Configured model services]
    Worker[Vault worker and antivirus] --> Models
    Job[Retention scheduler identity]
  end
  subgraph Database service
    Registry[Public organization directory and session routes]
    Tenant1[Tenant schema A]
    Tenant2[Tenant schema B]
  end
  API -->|Verified PostgreSQL TLS| Registry
  API --> Tenant1
  API --> Tenant2
  Worker --> Tenant1
  Job --> Tenant1
  Job --> Tenant2
  Migrator[Separate migration operator] --> Registry
  Migrator --> Tenant1
  Migrator --> Tenant2
```

## Database ER

```mermaid
erDiagram
  ORGANIZATIONS ||--o{ SESSION_ROUTES : routes
  ORGANIZATIONS ||--|| TENANT_SCHEMA : selects
  TENANT_SCHEMA ||--o| WORKSPACE_PROFILE : names
  TENANT_SCHEMA ||--o{ AUDIT_EVENTS : records
  TENANT_SCHEMA ||--o{ INCIDENTS : records
  ROLES ||--o{ ACCOUNTS : assigned
  ACCOUNTS ||--o{ SESSIONS : owns
  ACCOUNTS ||--o| MFA : enrolls
  ACCOUNTS ||--o{ ACCOUNT_SCOPES : has
  ACCOUNTS ||--o{ HISTORY : owns
  ACCOUNTS ||--o{ MODEL_ACTIVITY : accumulates
  ACCOUNTS ||--o{ VAULT_DOCUMENTS : uploads
  VAULT_DOCUMENTS ||--o{ VAULT_CHUNKS : stores
  VAULT_DOCUMENTS ||--o{ DOCUMENT_SCOPES : requires
  VAULT_DOCUMENTS o|--o{ INCIDENTS : references
  VAULT_DOCUMENTS ||--o| SLACK_IMPORTS : originates
  TENANT_SCHEMA ||--o{ DELETED_SLACK_SOURCES : suppresses
```

The schema selection and history's document-ID array are application
relationships. They are not cross-schema foreign keys.
