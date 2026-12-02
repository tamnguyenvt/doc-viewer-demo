# Architecture Notes

Each note details one section of architecture.md, under that
section's heading, as `NOTE-<nnn>: <title>`, numbered once and never reused.

## 1. Project Structure

None.

## 2. High-Level System Diagram

### NOTE-001: A cancelled search still finishes its source requests

When the client cancels a search, Doc Viewer Service does not abort the requests already
sent to the source systems. Each runs until it answers or times out, and an
answer is stored as a copy as usual. A search of the same VIN while that
request is on its way waits for it; a later one asks the source systems again,
and the stored copy is used only when a source fails ([DOCVIEWER-FR-014](spec-doc-viewer.md#docviewer-fr-014)).

**Why**: the work already sent is not wasted, and the stored copy is kept
fresh, without serving a copy that may be out of date while the source is up.

### NOTE-002: Breaker states

From [DOCVIEWER Story 7](spec-doc-viewer.md#docviewer-story-7---rest-a-source-system-that-keeps-failing-priority-p2). Each instance keeps a circuit breaker of its own for each source,
`CircuitBreaker` of the kernel's `shared/lib/circuit-breaker.lib.ts`, which wraps
cockatiel's (`circuitBreaker(handleAll, { halfOpenAfter, breaker: new
ConsecutiveBreaker(n) })`, `cockatiel` 3.2, whose half-open already holds
other calls on the trial as 4.x's `halfOpenSampling` would). It is made by the lib's
`CircuitBreakerFactory` the first time a source's key is asked for
(`findOrCreateCircuitBreaker`), with `SourceBreakerPolicy`'s numbers. A search only calls
`sourceCircuitBreaker.execute(...)` around the request it sends, after it holds
the request's own lock (NOTE-009), and reads the breaker nowhere else:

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
`VehicleDocumentFactory.create`, makes every document, fetched or cached, of the
source system the use case names, never one the document names: it checks
the metadata against one schema, and the content by its source's value object,
`SaleDocumentContent` or `ServiceRecordContent`; it sets `fromCache`, beside the
metadata, not in it. A new source system adds an adapter and a value object, and
no model.

**Why**: the user's call — what every document carries is known in one place and
checked by one schema, whatever each API calls it.

## 4. Data Stores

### NOTE-004: Redis keys and channels

| Key / channel | Holds | Lives |
|---|---|---|
| `cache:<source>:<vin>` | the last answer of the source for the VIN, as the JSON of its documents, each `{ metadata, fromCache, content }` with its `fetchedAt`, read back as the adapters hand a document over | 10 min |
| `inflight:<source>:<vin>` | the lock of the request on its way, as the JSON `{ requestId, lockedAt }` | 10 s, renewed by its sender every 5 s up to `lockedAt` plus its source API's own timeout, until it is unlocked |
| channel `inflight:<source>:<vin>` | how a request ended, `{ requestId, isAnswered }`, to its waiters | — |

A waiting search reads the lock after it subscribes, since pub/sub keeps no
message for a subscriber that came late.

### NOTE-008: A cache is written without waiting, and read only when its source fails

From [DOCVIEWER Story 3](spec-doc-viewer.md#docviewer-story-3---serve-the-last-known-documents-of-a-failed-source-priority-p2). Each answer a source gives is written to `cache:<source>:<vin>`
without the search waiting for it, even when it came after the 5 seconds a
search waits; a cache is read only when that source fails. Its documents are read
again by `VehicleDocumentFactory`, marked `fromCache`, with the `fetchedAt` of
the answer. `ForManagingVehicleDocumentCache` takes the documents a source
answered; the repository writes its documents as JSON and parses them back, each
document is read again by `VehicleDocumentFactory`, which refuses a `fetchedAt`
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
the cache, its documents not marked `fromCache`, as the source has just answered
([DOCVIEWER-FR-014](spec-doc-viewer.md#docviewer-fr-014)); `failed` or past the deadline, it goes as the holder does: the
cache marked `fromCache`, or the source unavailable. The lock lives as long as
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

### NOTE-005: Metrics and alerts

Sent by `elastic-apm-node` as custom metrics, read in Kibana.

| Metric | Type | Labels | Answers |
|---|---|---|---|
| `search.total` | counter | `result`: answered, partial, failed, refused | How many searches, and how many failed or were refused for an invalid VIN |
| `search.duration` | histogram (p50, p95, p99) | `result` | How long a user waits |
| `source.outcome.total` | counter | `source`, `outcome`: answered, stored_copy, unavailable | How often each source answers, falls back to its copy, or gives nothing |
| `source.call.duration` | histogram (p50, p95, p99) | `source`, `status`: ok, error, timeout, malformed | How slow each source is, and how it fails |
| `source.call.total` | counter | `source`, `status` | How many calls actually reach each source |
| `inflight.shared.total` | counter | `source` | How many searches waited for a call already on its way instead of calling again |
| `breaker.state` | gauge (0 closed, 1 half-open, 2 open) | `source` | Whether a source is being rested right now |
| `breaker.opened.total` | counter | `source` | How often a source is rested |
| `copy.age` | histogram, seconds | `source` | How old a served copy is |
| `copy.write.failed.total` | counter | `source` | Copies Redis did not store |
| `redis.command.duration` | histogram | `command` | Whether Redis slows the searches |

`source.call.total` against `source.outcome.total` shows the load sharing and
the breaker take off the sources. No metric holds a VIN or a document: a VIN
is recorded only on the search's trace ([DOCVIEWER-FR-015](spec-doc-viewer.md#docviewer-fr-015)).

**Alerts** (Kibana rules): a breaker open for more than 2 minutes; a source's
p95 call time above 3 s for 5 minutes; failed searches above 5% for
5 minutes.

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

```bash
SALES_BEHAVIOUR=fail pnpm start:mock-sales
SERVICE_BEHAVIOUR=slow SERVICE_DELAY_MS=6000 pnpm start:mock-service-system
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

## 12. How GenAI assisted the design

None.

## 13. Assumptions

None.
