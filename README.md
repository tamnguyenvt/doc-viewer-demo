# Unified Document Viewer

One view of every document of a vehicle: search a VIN, get the documents of
the Sales System and the Service System in one answer, grouped by the source
system that holds them.

## Index

1. [`Keyloop Coding Challange.pdf`](specs/Keyloop%20Coding%20Challange.pdf) —
   the challenge; the Document Viewer is its Exercise D.
2. [`features.md`](specs/features.md)
3. [`spec.md`](specs/spec.md)
4. [`architecture.md`](specs/architecture.md)
5. [`architecture-notes.md`](specs/architecture-notes.md)
6. [`ADR.md`](specs/ADR.md) — the decision records
7. [`plan.json`](specs/plan.json)

## The contract

The Document Viewer Service publishes its contract, an OpenAPI 3.1 document,
while it runs:

```bash
curl -s -w '%{stderr}HTTP %{http_code}\n' http://localhost:3000/openapi.json | jq
```

It describes the one search, `GET /vehicles/{vin}/documents`: the VIN it
takes, the answer with its documents and outcomes, and every error, each
answer with an example by name. Each example below runs against the running
service and answers as the contract's example of the same name, but for the
time each document was fetched, `fetchedAt`, which is the time of your search.
Each command prints the answer's HTTP status on a line of its own, then its
body through jq.

## Start the services

Node 22 or later, pnpm, Docker and jq.

```bash
pnpm install
docker compose up -d
ELASTIC_APM_SERVER_URL=http://localhost:8200 pnpm start:doc-viewer   # on port 3000
```

`ELASTIC_APM_SERVER_URL` sends each search to the APM Server, to read in
Kibana (below); without it, the Document Viewer records and sends nothing,
and Kibana stays empty.

The mocked Sales System answers on port 3001 and the mocked Service System on
port 3002, each in a container of its own. A mocked source system reads how it
behaves once, when it starts: `docker compose up -d` with `SALES_BEHAVIOUR` or
`SERVICE_BEHAVIOUR` set to `answer`, `fail`, `slow` or `malformed` starts it
again set so; with neither set, it answers.

Run the examples in the order below, from a fresh start: the Document Viewer
keeps each source system's last answer for a VIN 10 minutes and serves it
when that source system fails, and stops asking a source system for 30
seconds after 5 failed requests in a row. To start afresh, empty Redis
(`docker compose exec redis redis-cli FLUSHALL`) and start the Document
Viewer again.

## Examples

### `bothSourcesAnswered`

Both source systems answer: every document of the vehicle, grouped by source
system. Answers 200.

```bash
curl -s -w '%{stderr}HTTP %{http_code}\n' http://localhost:3000/vehicles/1HGCM82633A004352/documents | jq
```

### `vinWithoutDocuments`

A valid VIN neither source system holds documents for: each group is empty,
not an error. Answers 200.

```bash
curl -s -w '%{stderr}HTTP %{http_code}\n' http://localhost:3000/vehicles/2T1BURHE0JC000003/documents | jq
```

### `invalidVin`

A VIN of 16 characters is refused with its reason, and no source system is
asked. Answers 400.

```bash
curl -s -w '%{stderr}HTTP %{http_code}\n' http://localhost:3000/vehicles/1HGCM82633A00435/documents | jq
```

### `salesServedFromCache`

The Sales System fails within 10 minutes of `bothSourcesAnswered`: its
documents come from its stored copy, its group marked `fromCache`, each
document with the time it was fetched. Start the mocked Sales System again,
set to fail:

```bash
SALES_BEHAVIOUR=fail docker compose up -d mock-sales
```

Then search:

```bash
curl -s -w '%{stderr}HTTP %{http_code}\n' http://localhost:3000/vehicles/1HGCM82633A004352/documents | jq
```

Answers 200.

### `salesCouldNotBeFetched`

The Sales System still fails, and nothing of it is stored for this VIN: the
Service System's documents are answered, and the Sales System is named in
`unavailableSources` with the reason. Answers 200.

```bash
curl -s -w '%{stderr}HTTP %{http_code}\n' http://localhost:3000/vehicles/JH4KA9650MC000002/documents | jq
```

### `salesDidNotAnswerInTime`

The Sales System answers after 6 seconds, past the 5 seconds a search waits
for it: the search answers within 5.5 seconds, the Sales System named in
`unavailableSources` with the reason. Start the mocked Sales System again,
set to answer slowly:

```bash
SALES_BEHAVIOUR=slow docker compose up -d mock-sales
```

Then search:

```bash
curl -s -w '%{stderr}HTTP %{http_code}\n' http://localhost:3000/vehicles/JH4KA9650MC000002/documents | jq
```

Answers 200.

### `noSourceYieldsDocuments`

Both source systems fail and neither has a stored copy for the VIN: the
search fails, naming both. Start both mocked source systems again, set to
fail:

```bash
SALES_BEHAVIOUR=fail SERVICE_BEHAVIOUR=fail docker compose up -d mock-sales mock-service-system
```

Then search:

```bash
curl -s -w '%{stderr}HTTP %{http_code}\n' http://localhost:3000/vehicles/5YJ3E1EA7KF000004/documents | jq
```

Answers 503.

### No example: `internalFault`

The contract's `internalFault`, answered 500, is what a search answers when
something goes wrong on the Document Viewer's side; no request brings it
about on purpose, so it has no command here. It tells nothing of the
service's insides.

## See each search in Kibana

Kibana answers on http://localhost:5601, with no sign-in: security is off in
this local stack. With the Document Viewer started with
`ELASTIC_APM_SERVER_URL`, run a few searches, wait some 30 seconds for the
agent to send them, then open **Observability → APM → Services →
`doc-viewer`**: each search is a transaction holding its VIN, each source
system's outcome and time, and a span for each request to a source system and
to Redis; the counts of searches and of each source system's outcomes are
among its metrics. No title, link or body of a document is recorded. The APM
Server sets its data up on the first search it receives: do not add the APM
integration Kibana offers while it is empty.

## How GenAI assisted the design

I built my own cherry-works here https://github.com/tamnguyenvt/cherry-works (public but i did not advertise it)
This framwork is to build "charters" (group of guideline, skill, subagent task, playbook workflow, mcp gatewway, script, ... ) to standardize harness engineering with AI Agent. Work across different agent provider.

In this project, i created 2 charters:

- sdd charter for spec-driven development. Help me to plan, break down ideas into storys, functional requirements, successful criteria, validate and ensure the spec consistent over time, between spec each other and between spec and code
- coding standard includes hexagonal architecture, file naming, coding convention
- implementing with tdd approach with
- code review themselves (very strict review with tens of rounds)
- me to final review and make approval
- playbooks i usually use: /sdd-quality, /sdd-code-smell, /sdd-plan, /sdd-implement
