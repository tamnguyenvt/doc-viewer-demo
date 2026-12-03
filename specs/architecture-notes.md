# Architecture Notes

Each note details one section of architecture.md, under that
section's heading, as `NOTE-<nnn>: <title>`, numbered once and never reused.

## 1. Project Structure

None.

## 2. High-Level System Diagram

### NOTE-001: A cancelled search still finishes its source requests

When the client cancels a search, Doc Viewer Service does not abort the requests already
sent to the source systems. Each runs until it answers or times out, and an
answer is cached as usual. A search of the same VIN while that
request is on its way waits for it; a later one asks the source systems again,
and the cache is used only when a source fails ([DOCVIEWER-FR-014](spec-doc-viewer.md#docviewer-fr-014)).

**Why**: the work already sent is not wasted, and the cache is kept
fresh, without serving a cache that may be out of date while the source is up.

### NOTE-002: Breaker states

From [DOCVIEWER Story 7](spec-doc-viewer.md#docviewer-story-7---rest-a-source-system-that-keeps-failing-priority-p2). Each instance keeps a circuit breaker of its own for each source,
`CircuitBreaker` of the kernel's `shared/lib/circuit-breaker.lib.ts`, which wraps
cockatiel's (`circuitBreaker(handleAll, { halfOpenAfter, breaker: new
ConsecutiveBreaker(n) })`, `cockatiel` 3.2, whose half-open already holds
other calls on the trial as 4.x's `halfOpenSampling` would). It is made by the lib's
`MemoizedCircuitBreakers` the first time a source's key is asked for
(`findOrCreateCircuitBreaker`), with `SourceBreakerPolicy`'s numbers. A search reads
the breaker first, by `throwIfOpen()`, before the request's own lock
(NOTE-009): open, it neither waits on another instance's request nor holds a
lock whose waiters it would tell a request failed unsent. It then calls
`sourceCircuitBreaker.execute(...)` around the request it sends, after it holds
that lock, and reads the breaker nowhere else:

- **Closed**: the source is called. 5 requests in a row fail → **open**.
- **Open**: the source is not called for 30 s; `execute` raises at once, and
  the search is served its cache, or told the source could not be fetched.
- **Half-open**: after 30 s, the first call is the one trial of the instance,
  until it ends; every other call is held until then, as cockatiel holds it —
  sent if the trial answered, refused if it failed — a search waiting no longer
  than its 5 s. A call held on the trial is sent once it answers, however long
  that took, so it may outlive its lock (NOTE-009) and another search of its VIN
  send one more request — the user's call, for the simpler logic. Answered → closed; failed → open 30 s more, for this instance
  alone (NOTE-003). A search waiting on its VIN's request
  calls nothing, so the trial is left to a search that sends one.
  A call held on the trial holds its request's lock while it waits: refused as
  the trial fails, it sends nothing and frees the lock as failed
  (`#unlockSourceRequest(heldSourceRequestLock, false)`), so a search of
  another instance waiting on that lock is told the source failed and serves
  its cache or names it unavailable, though its own breaker is closed and the
  source was not asked — the user's call, known and accepted
  ([DOCVIEWER-FR-026](spec-doc-viewer.md#docviewer-fr-026)); telling the waiters "not sent", for them to lock again,
  would need a third ending on the lock port and both its adapters.

A request counts by how it ends, not by the 5 s a search waits for it: it
fails when its source fails, answers with what cannot be read, or is dropped at
its API's own timeout (`SALES_TIMEOUT_MS`, `SERVICE_TIMEOUT_MS`). Only the
search that sent a request counts it, never one that waited on it (NOTE-009).
An answer while closed counts the failures from none; only the trial's answer
closes an open breaker, as cockatiel does. A request on its way is never held
by the breaker: it ends as it would, its answer cached, and counts as it ends;
failing, it opens the breaker again — half-open too — once the failures in a
row reach 5. The breaker opening is
reported once, `OpenSourceBreakerFault`, through the factory's
`onCircuitBreakerOpened`; each search it is not asked for meanwhile reports
the lib's `CircuitBreakerFault` (a `LibFault`, naming the breaker's key) as
any failure of a source — the user's call.

**Why**: the user's calls — a late answer is still an answer, stored as any
other (NOTE-008); a trial per instance, as each instance keeps its own breaker
(NOTE-003); the breaker a lib, cockatiel's, so the search only executes
through it. The cost: with several instances, a source still failing is called
once by each of them when its 30 s are over.

### NOTE-003: Each instance keeps its own breaker, shared with none

From [DOCVIEWER Story 7](spec-doc-viewer.md#docviewer-story-7---rest-a-source-system-that-keeps-failing-priority-p2). Each instance of the Doc Viewer Service keeps a breaker of its own
for each source system, in memory, and shares it with no other: it counts its
own failures, opens on its own 5th, tries its own trial and closes on its own
answer. A search reads only its instance's breaker; Redis holds no breaker.

**Why**: the user's call — as most services do, and as cockatiel does; a shared
state, kept through Redis pub/sub, was built and dropped: its resyncs, stale
messages and missed closes cost more than it saved for two source systems
served from a cache. The cost: with N instances, a source failing is asked up
to 5 × N times before every instance rests it, and N times each 30 s while it
still fails.

### NOTE-011: Each source API's adapter hands its documents over in one shape

From [DOCVIEWER Story 6](spec-doc-viewer.md#docviewer-story-6---ask-a-source-system-once-for-searches-of-the-same-vin-at-the-same-time-priority-p2). Every source API's adapter maps what its API lists to
`RawSourceDocument`, `{ metadata: { id, type, title, fetchedAt, url }, content }`,
before it returns to the app: `fetchedAt` the time its `ForReadingClock` reads when
the API answered, `content` the document as that API gives it. One factory,
`SourceDocumentFactory.create`, makes every document, fetched or cached, of the
source system the use case names, never one the document names: it checks
the metadata against one schema, and the content by its source's value object,
`SaleDocumentContent` or `ServiceRecordContent`. Whether documents come from the
cache is told of their source system's answer in the search, never of a document
(from the user's call of 2026-12-03). A new source system adds an adapter and a value object, and
no model.

**Why**: the user's call — what every document carries is known in one place and
checked by one schema, whatever each API calls it.

## 3. Core Components

### NOTE-012: The contract is served by the service, and the README's examples are its examples

From [DOCVIEWER Story 5](spec-doc-viewer.md#docviewer-story-5---try-every-search-from-its-published-contract-priority-p3). The Doc Viewer Service serves its contract at
`GET /openapi.json`, an OpenAPI 3.1 document generated by `@hono/zod-openapi`
from the route's own zod schemas in `presentation/http/documents.routes.ts`, so
it cannot describe an answer the route does not give. Each answer carries
examples by name, kept in `SEARCH_DOCUMENTS_EXAMPLES_BY_STATUS` of `presentation/http/search-documents.examples.ts`,
each checked by `satisfies` against the DTO type of its answer. The contract
carries the version of `package.json`, which `main.ts` hands to
`createDocumentsRoutes`.
The README holds a command-line example under a heading of each example's
name; the route's tests run the last `curl` of each against the service set to
that outcome and compare the answer with the contract's example of that name,
so neither can drift from what the service answers. `internalFault` has no
command: no request brings it about on purpose.

**Why**: the user's calls — the command-line examples live in the README; the
examples are named on each answer rather than set on the zod schemas, whose
`.openapi({ examples })` lands as an unnamed `schema.examples` list the README
could not name; `internalFault` keeps its example in the contract with no
command.

### NOTE-013: The answer names each source system in one place, and waits through the clock

From [DOCVIEWER Story 8](spec-doc-viewer.md#docviewer-story-8---keep-the-code-to-the-projects-guides-priority-p3). `SourceSystemNameSchema` of `app/port/in/doc-viewer.dto.ts`
names every source system the answer knows; a document's `metadata.source`,
the keys of `sources` and those of `unavailableSources` are built from its
options, so a source system added there is added to every place of the answer
and of the contract. The domain's `SourceSystem` keeps its own names, as the
DTO file imports no domain. The use case waits for a source system's deadline
through `ForReadingClock.waitForDuration`, cancelled by an `AbortSignal` once the answer
is in, never by a timer of its own.

**Why**: the user's calls — one place for the names in the contract, which
`/openapi.json` shows unchanged; time reached only through the clock port.

## 4. Data Stores

### NOTE-004: Redis keys and channels

| Key / channel | Holds | Lives |
|---|---|---|
| `cache:<source>:<vin>` | the last answer of the source for the VIN, as the JSON of its documents, each `{ metadata, content }` with its `fetchedAt`, a `fromCache` of a cache written before left out, read back as the adapters hand a document over | 10 min |
| `inflight:<source>:<vin>` | the lock of the request on its way, as the JSON `{ requestId, lockedAt }` | 10 s, renewed by its sender every 5 s up to `lockedAt` plus its source API's own timeout, until it is unlocked |
| channel `inflight:<source>:<vin>` | how a request ended, `{ requestId, isAnswered }`, to its waiters | — |

A waiting search reads the lock after it subscribes, since pub/sub keeps no
message for a subscriber that came late.

### NOTE-008: A cache is written without waiting, and read only when its source fails

From [DOCVIEWER Story 3](spec-doc-viewer.md#docviewer-story-3---serve-the-last-known-documents-of-a-failed-source-system-priority-p2). Each answer a source gives is written to `cache:<source>:<vin>`
without the search waiting for it, even when it came after the 5 seconds a
search waits; a cache is read only when that source fails. Its documents are read
again by `SourceDocumentFactory`, with the `fetchedAt` of the answer, its
source system's answer marked `fromCache`. `ForManagingSourceDocumentCache` takes the documents a source
answered; the repository writes its documents as JSON and parses them back, each
document is read again by `SourceDocumentFactory`, which refuses a `fetchedAt`
that is no time; what is no list of documents is no cache. The 10 minutes are the key's own
expiry, `PXAT` the fetch's `fetchedAt` plus
`CachingSourcePolicy.cacheLifetimeMs`: past it Redis gives no key, and so no cache;
`InMemorySourceCacheRepository` expires each by the `ForReadingClock` port in
the same way. Redis
out of reach costs a search its caches, never the search: the client is
created with `disableOfflineQueue`, so a command fails at once, and with
`commandOptions: { timeout: 300, rejectInFlight: true }`, so a command Redis
does not answer within 300 ms fails too, sent or not, keeping a failed source's
search within 5.5 seconds. While the client is not `isReady` the repository
sends no command, a write doing nothing and a read finding no cache, and the
outage is reported once, by the client's `error`; any other failure is
reported. Redis is reached at `REDIS_URL`, `redis://localhost:6379` by
default.

**Why**: a search waits for no write it does not need, and an expired cache is
gone where it is kept, with no second check of its age — the user's call.

### NOTE-009: A request on its way is shared through Redis, by every instance

From [DOCVIEWER Story 6](spec-doc-viewer.md#docviewer-story-6---ask-a-source-system-once-for-searches-of-the-same-vin-at-the-same-time-priority-p2). `ForLockingSourceRequest`, by `RedisSourceRequestLock`, keeps no request in an
instance's memory, so the Doc Viewer Service scales out with no instance asking
a source system again for a VIN another is asking it for. The lock knows only a
key: the use case names it `<source>:<vin>`. Before it asks, a search calls
`lockSourceRequest(requestKey, expiresAt)`, one `SET inflight:<requestKey> … NX
GET PXAT`, which needs Redis 7.0 or later: free, the lock's `holder` is `me` and the search sends the
request; held, it is `others`, with the `requestId` and `lockedAt` the lock
holds; Redis out of reach, or the lock failing, it gets no lock and sends its
own request, the failure reported, as Redis out of reach costs a search its
caches, never the search (NOTE-008). The holder writes the answer to the cache
as any answer, `cache:<source>:<vin>` with its new `fetchedAt`, and only once it
is written does `unlockSourceRequest` free the lock and publish `{ requestId,
isAnswered: true }` on `inflight:<requestKey>`, in one Lua script that deletes
the lock only while its `requestId` is still the holder's, so a waiter that
listens after it finds no lock and one before it hears it; a failure, or a cache write that
fails, publishes `isAnswered: false`. A waiter's `waitForSourceRequest`
subscribes on a connection of its own (`redisClient.duplicate()`), then reads the
lock: no longer its request's, the request ended before it listened, `missed`,
and the search locks the key again, as no request is on its way now, until 5 s
after the search began, past which it counts the source as late and locks no
more (from [DOCVIEWER Story 7](spec-doc-viewer.md#docviewer-story-7---rest-a-source-system-that-keeps-failing-priority-p2), the user's call); else it
waits until `lockedAt` plus 5 s: the deadline counts from when the request was
sent, not from when the waiter came ([DOCVIEWER-FR-009](spec-doc-viewer.md#docviewer-fr-009)). `answered`, the waiter reads
the cache, its source system not marked `fromCache`, as it has just answered
([DOCVIEWER-FR-014](spec-doc-viewer.md#docviewer-fr-014)); `failed` or past the deadline, it goes as the holder does: the
cache, its source system marked `fromCache`, or the source unavailable. The lock lives as long as
the request is on its way: 10 s, renewed by its holder every 5 s, up to
`expiresAt`, the lock time plus its source API's own timeout, `requestTimeoutMs`
of its fetching port, at which the `Http*` adapter drops the request
(`AbortSignal.timeout`); so a search coming past 5 s while the request still runs
sends none of its own, is told at once that the source did not answer within 5
seconds, and is served its cache. A holder that dies leaves it no longer than 10 s. Only the holder writes the
cache — the user's calls.

**Why**: the user's call, so the API scales horizontally with no promise kept
in memory. The cost: two Redis round trips before a source is asked, and
`lockedAt` written on one instance and waited on by another rests on their
clocks in step.

## 5. External Integrations / APIs

None.

## 6. Deployment & Infrastructure

### NOTE-005: Each search is a transaction of the APM agent, and is counted

From [DOCVIEWER Story 4](spec-doc-viewer.md#docviewer-story-4---see-how-each-search-and-each-source-system-fared-priority-p3). The Elastic APM agent, `elastic-apm-node` 4.19.0 pinned,
is started before the service by `pnpm start:doc-viewer`'s `--require` of
`start-elastic-apm.script.cjs`. It keeps a transaction for each request,
current through AsyncLocalStorage, and adds its `traceparent` to each request
sent to a source system, each a span of it. Each Redis command is a span of it
too, made by the script from node-redis's `node-redis:command` tracing channel,
named by its command and key; a `GET` is labelled `hit`. It sends to
`ELASTIC_APM_SERVER_URL`; unset, it records nothing. It captures no body; a
URL keeps no query, and a search refused for its VIN keeps no URL.

The use case names the transaction `search documents by VIN` and labels it
`vin` once what was typed is a VIN. A search's trace tells each source system's
outcome and time: its request, with its status code; none where the breaker
blocked it; its cache read after a failure, `hit` where it was served its cache.
A search waiting on another's request (NOTE-009) has no request of its own: its
lock found held and its cache read tell it waited; how that request ended is in
the trace of the search that sent it.

| Metric | Type | Labels | Answers |
|---|---|---|---|
| `search.total` | counter | `result`: answered, partial, failed, refused | How many searches, and how many failed or were refused for an invalid VIN |
| `search.duration` | histogram, ms | `result` | How long a user waits |
| `source.success.total` | counter | `source`, `from`: origin, cache | How often each source's documents came from it, or from its cache once its request failed |
| `source.failure.total` | counter | `source` | How often each source's request failed, for any reason: an error, a 429 too, no answer in 5 s, or the breaker blocking it |

A failure served the cache counts both a failure and a success `from: cache`.
How long each source takes is read from the spans of the requests sent to it,
whose latency the APM keeps by dependency; no metric of the service repeats it.
Each metric is a model of the domain (`domain/models/metrics/`) of the shape
`ForRecordingApm` declares, its name and labels, a histogram's with its value;
the search counts each source's outcome once every source has ended. `ElasticApm` records
them through a `MeterProvider` of its own, the agent's sending each metric twice
in 4.19.0. No label, span or metric holds a document's title, link or body
([DOCVIEWER-FR-015](spec-doc-viewer.md#docviewer-fr-015)), and no metric a VIN.

**Why**: the user's calls — Elastic APM as the overview names it, run by
`docker-compose.yml` on 127.0.0.1; the agent owns each request's transaction,
so a use case only says what happened; only the metrics Story 4 needs
([DOCVIEWER-FR-016](spec-doc-viewer.md#docviewer-fr-016)).

## 7. Security Considerations

None.

## 8. Development & Testing Environment

### NOTE-007: The mocked source systems are set at start

From [DOCVIEWER Story 2](spec-doc-viewer.md#docviewer-story-2---keep-answering-when-a-source-system-fails-priority-p1). Each mock reads its behaviour once, when it starts:
`SALES_BEHAVIOUR` or `SERVICE_BEHAVIOUR` — `answer` (the default), `fail`
(503), `slow` (answers after `SALES_DELAY_MS` or `SERVICE_DELAY_MS`, 6000 by
default, a delay refused with any other behaviour) or `malformed` (200 with a
body that is not JSON). A value it cannot read stops it at start. It has no route to
change it while it runs: another behaviour is another start. Tests hand the
same behaviour to `createSaleDocumentsRoutes()` and
`createServiceRecordsRoutes()`.

Both run in Docker, as `mock-sales` and `mock-service-system` of
`docker-compose.yml`, from one image the root `Dockerfile` builds: each its own
`pnpm start:*` script, on ports 3001 and 3002 of `127.0.0.1`. Compose hands
each its behaviour, `answer` where none is set, and its delay only where one is
set; `docker compose up -d` with another behaviour starts it again (from
[DOCVIEWER Story 5](spec-doc-viewer.md#docviewer-story-5---try-every-search-from-its-published-contract-priority-p3), the user's call).

```bash
SALES_BEHAVIOUR=fail docker compose up -d mock-sales
SERVICE_BEHAVIOUR=slow SERVICE_DELAY_MS=6000 docker compose up -d mock-service-system
```

### NOTE-010: The Doc Viewer Service's config is read once from the environment

From [DOCVIEWER Story 6](spec-doc-viewer.md#docviewer-story-6---ask-a-source-system-once-for-searches-of-the-same-vin-at-the-same-time-priority-p2). `main.ts`, the composition root, is where the Doc
Viewer Service's settings are read, as `hexagonal-architecture` sets them up
once there and hands them to the adapters. At start it fills the environment
from the env file of the directory it starts in, where there is one
(`process.loadEnvFile`), a variable already set winning, then reads `PORT`,
`REDIS_URL`, `SALES_URL`, `SERVICE_URL`, and each source API's own timeout,
`SALES_TIMEOUT_MS` and `SERVICE_TIMEOUT_MS`, 30000 ms where unset; a timeout that
is no whole number of milliseconds above 0 is refused by its `Http*` adapter, at
start. `.env.example` lists every variable with its default. The mocks still
read their own (NOTE-007).

**Why**: the user's call — the settings read in one place, each source system
API with a timeout of its own.

## 9. Future Considerations / Roadmap

None.

## 10. Project Identification

None.

## 11. Glossary / Acronyms

None.

## 12. Assumptions

None.
