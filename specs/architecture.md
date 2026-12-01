# Architecture Overview

Unified Document Viewer — Keyloop challenge, Scenario D.

## 1. Project Structure

```
src/module/
  shared/                  kernel: domain/libs (zod…), faults, DTO base, logging, metrics, tracing
  doc-viewer/              Doc Viewer Service
    app/                   use cases, app/port/in, app/port/out
    domain/                models, services
    infra/                 Redis; http/: the source systems' HTTP clients; in-memory/: their twins
    presentation/http/     Hono routes and the OpenAPI contract
    tests/
    module.ts              what other modules import of it: nothing yet
    main.ts                this service's composition root, reading its settings (NOTE-010)
  mock-sales/              fake Sales System
    presentation/http/     routes and sample data, no other layer, no tests
    module.ts              the routes, for the doc-viewer's tests
    main.ts
  mock-service-system/     fake Service System, laid out as mock-sales
specs/                     spec, this document, decisions
docker-compose.yml         one container per service, one image, its own main.ts; Redis alone for now, the services run by pnpm start:*
```

Laid out as the charter's hexagonal architecture, each service holding its
own `presentation/`. Each service runs on its own, from its
own `main.ts` and port; Doc Viewer Service calls the mocks over HTTP as it
would the real systems.

| Layer | Holds |
|---|---|
| `domain` | models, value objects and the rules — no I/O, no library but through `shared/domain/libs` |
| `app` | the use cases and their ports |
| `infra` | the adapters behind the driven ports |
| `presentation` | the Hono routes, parsing input and calling a driver port |

dependency-cruiser stops the layers from leaking into each other.

## 2. High-Level System Diagram

```mermaid
flowchart LR
  client(["API client"])

  subgraph viewer["Unified Document Viewer"]
    api["Doc Viewer Service"]
    redis[("Redis")]
  end

  sales["Sales System"]
  service["Service System"]
  elastic["Observability backend"]

  client -- "search by VIN" --> api
  api -- "documents of a VIN,<br/>both in parallel" --> sales
  api -- "documents of a VIN,<br/>both in parallel" --> service
  api -- "stored copies, in-flight locks,<br/>breaker state (pub/sub)" --> redis
  api -.-> elastic

  classDef container fill:#1168bd,stroke:#0b4884,color:#fff
  classDef store fill:#1168bd,stroke:#0b4884,color:#fff
  classDef external fill:#999,stroke:#6b6b6b,color:#fff
  classDef person fill:#08427b,stroke:#052e56,color:#fff
  class api container
  class redis store
  class sales,service,elastic external
  class client person
```

### Data flow


1. Doc Viewer Service receives VIN.
2. For each source, in parallel:
  - check circuit breaker open (cb status stored in instance memory, continuoysly synced with cb status in redis)
  - cb is open, try to serve cache copy (if exists)
  - set fetching flag (redis) to avoid same sources requeested to server at the same time
  - subscribe (redis) for results
  - fetched successfully, asynchronously create result cache to redis
  - fetched failed or subscription timeout, try to serve from cache

3. Doc Viewer Service merges both lists, each document tagged with its source.
4. Both sources give nothing → the search fails.

Notes: [NOTE-001](architecture-notes.md#note-001-a-cancelled-search-still-finishes-its-source-requests),
[NOTE-009](architecture-notes.md#note-009-a-request-on-its-way-is-shared-through-redis-by-every-instance),
[NOTE-002](architecture-notes.md#note-002-breaker-states),
[NOTE-003](architecture-notes.md#note-003-breaker-state-is-synced-by-pubsub-failures-are-counted-per-instance).

## 3. Core Components

### 3.1. Frontend

None. Stubbed by the OpenAPI contract and cURL examples.

### 3.2. Backend Services

| Service | What it does |
|---|---|
| **Doc Viewer Service** | Receives the user's search, calls the source systems, shares an in-flight call, keeps the stored copies and the circuit breakers. |
| **Mock Sales / Mock Service** | Fake source systems; can be set to answer, fail, be slow or return garbage. |

### 3.3. Technologies

| Technology | Why |
|---|---|
| TypeScript, Node.js | One language everywhere; non-blocking I/O handles many waiting requests cheaply. |
| Hono + @hono/zod-openapi | Every service: small and fast; the OpenAPI contract is generated from the zod schemas of the routes. |
| Hexagonal modules | Swap the store or logging backend without touching business logic; easy to unit-test. |
| One package, one `main.ts` per service | The services share the kernel without publishing it, and each still runs on its own. |
| Redis | Copies live 10 minutes, so no durable store is needed; locks with TTL and pub/sub share one view across instances. |
| Elastic APM | Logs, metrics and traces from one agent, viewed in Kibana. |
| Biome, dependency-cruiser | Lint/format; keep the architecture's layers clean. |
| Jest (ts-jest) | Unit and HTTP tests, each use case driven through its port over `InMemory*` adapters. |
| Docker Compose | Standardize local development. |

## 4. Data Stores

| Store | Type | Purpose |
|---|---|---|
| Redis | in-memory key-value, pub/sub | Stored copies (10 min), in-flight locks and outcomes, breaker state |

Redis keeps nothing across a restart that matters: a lost copy only means one
fewer fallback for at most 10 minutes. Its keys are in the notes:
[NOTE-004](architecture-notes.md#note-004-redis-keys-and-channels).

## 5. External Integrations / APIs

| System | Integration |
|---|---|
| Elastic Stack | `elastic-apm-node` in each service → Elastic Agent → Elasticsearch → Kibana |

## 6. Deployment & Infrastructure

### Observability

**How it is wired**

```
Doc Viewer Service
  └─ elastic-apm-node ──► Elastic Agent ──► Elasticsearch ──► Kibana
```

**Metrics**: searches, each source's outcomes, calls and times, calls shared,
breaker state, copies served and Redis time — read in Kibana. Each metric:
[NOTE-005](architecture-notes.md#note-005-metrics-and-alerts).

## 7. Security Considerations

None.

## 8. Development & Testing Environment

- Tests in one `tests/` folder per module, its folders mirroring the
  module's layers (`tests/app/…`, `tests/infra/…`);
- Tests: Jest (ts-jest), `pnpm test`;
- Checks: Biome (`pnpm lint`), TypeScript (`pnpm typecheck`),
  dependency-cruiser (`pnpm lint:deps`).

## 9. Future Considerations / Roadmap

None.

## 10. Project Identification

- **Project**: Unified Document Viewer — Keyloop Technical Assessment
- **Contact**: Tam Nguyen
- **Last update**: 2026-11-29

## 11. Glossary / Acronyms

- **VIN**: Vehicle Identification Number.
- **Source system**: Sales System or Service System.
- **Stored copy**: the last documents a source returned for a VIN, kept
  10 minutes.
- **In-flight call**: a call to a source for a VIN on its way; other searches
  of that VIN wait for it.
- **CB**: circuit breaker

## 12. How GenAI assisted the design

Built with Claude Code as a collaborator; the developer decided, the AI
proposed and checked.

- The AI read the challenge and mapped it to a spec before any design.
- The developer chose the stack and shape; the AI checked each choice
  against the spec and pushed back where it broke something.
- The developer reviewed the AI's work, challenged some points and asked
  the AI to change them.
- The AI wrote the documents; the developer reviewed them so a person can
  read them.

## 13. Assumptions

Destination API has etag cache.
