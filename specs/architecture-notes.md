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

- **Closed**: the source is called. 5 failures in a row → **open**.
- **Open**: the source is not called for 30 s.
- **Half-open**: after 30 s, one trial call (`SET trial:<source> NX`), so
  only one instance makes it. Answered → closed; failed → open 30 s more.

### NOTE-003: Breaker state is synced by pub/sub, failures are counted per instance

Each Doc Viewer Service instance holds the breaker state of each source in memory and
subscribes to the Redis channel `breaker`; a search reads only that memory.
Failures in a row are counted in memory too; the instance that reaches 5 opens
the breaker in Redis and publishes it, and every instance stops calling the
source. Redis is called only when a breaker changes, for the one trial call,
and on start or reconnect to read the state pub/sub may have missed.

**Why**: asking Redis on every search would add a round trip to each call to a
source. The cost: with several instances, a source fails more than 5 times
before it is rested, since each instance counts its own failures.

## 3. Core Components

None.

## 4. Data Stores

### NOTE-004: Redis keys and channels

| Key / channel | Holds | Lives |
|---|---|---|
| `cache:<source>:<vin>` | the last answer of the source for the VIN, as the JSON of its documents, each `{ metadata, content }` with its `fetchedAt` | 10 min |
| `inflight:<source>:<vin>` | the lock of the call on its way; its value is the `callId` | 5.5 s |
| `result:<source>:<vin>:<callId>` | the outcome of that call, for searches waiting on it | 10 s |
| `breaker:<source>` | the breaker open, and when it opened | 30 s |
| `trial:<source>` | the lock of the half-open trial call | 5.5 s |
| channel `breaker` | breaker changes, to every instance | — |
| channel `inflight:<source>:<vin>` | the `callId` of a call that ended, to its waiters | — |

A waiting search reads `result:…` after it subscribes, since pub/sub keeps no
message for a subscriber that came late. When `breaker:<source>` expires, the
breaker is half-open.

### NOTE-008: A cache is written without waiting, and read only when its source fails

From [DOCVIEWER Story 3](spec-doc-viewer.md#docviewer-story-3---serve-the-last-known-documents-of-a-failed-source-priority-p2). Each answer a source gives is written to `cache:<source>:<vin>`
without the search waiting for it, even when it came after the 5 seconds a
search waits; a cache is read only when that source fails. Its documents are read
again by the source's own factory, marked `fromCache`, with the `fetchedAt` of
the answer. `ForManagingVehicleDocumentCache` takes the documents a source
answered; the repository writes its documents as JSON and parses them back, each
document is read again by its source's factory, which refuses a `fetchedAt`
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
