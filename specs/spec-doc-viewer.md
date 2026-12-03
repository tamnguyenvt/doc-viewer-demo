# Spec: Document Viewer — one view of every document of a vehicle

**Created**: 2026-11-28

**Updated**: 2026-12-03

**Input**: Exercise D in Keyloop Coding Challange.pdf

## Overview

Dealership staff — sales, service and back office — today look for a vehicle's
documents in two separate systems. The Document Viewer gives them one place:
enter a VIN, get every document of that vehicle from both source systems in one answer,
grouped by the source system that holds it. It exists so nobody has to search twice or
miss a document held by the other source system, and so a search still answers with
what it can when one of the systems is down.

## Clarifications

- Q: Which layer is built in full, and which is mocked? → A: The backend, answering clients through an API and keeping a short-lived cache of each source system's last answer; the two source systems are mocked, and the client side is stubbed by an API contract and command-line examples, no user interface ([DOCVIEWER-FR-008](#docviewer-fr-008), [DOCVIEWER-FR-017](#docviewer-fr-017), Out of Scope).
- Q: What does the cache hold? → A: The last documents each source system returned for each VIN, for 10 minutes after they were fetched; when that source system then fails or times out, the cache is returned in its place, marked as possibly out of date with the time it was fetched ([DOCVIEWER-FR-013](#docviewer-fr-013), [DOCVIEWER-FR-014](#docviewer-fr-014)).
- Q: What happens when a source system fails and nothing of it is cached? → A: The documents of the other source system are still returned, each source system unavailable for it named with the reason; a source system not answering within 5 seconds counts as failed; only when neither source system yields anything does the search fail ([DOCVIEWER-FR-009](#docviewer-fr-009) to [DOCVIEWER-FR-012](#docviewer-fr-012), Edge Cases).
- Q: What makes a VIN valid? → A: Exactly 17 letters and digits, none of them I, O or Q, case ignored and surrounding spaces trimmed; the check digit is not checked; an invalid VIN is refused with its reason and no source system is asked ([DOCVIEWER-FR-002](#docviewer-fr-002), Edge Cases).
- Q: What does each document carry, and in what order is the list? → A: Its metadata — its source system, its id in that source system, its type, its title, the time it was fetched from that source system and a link to open it there — and its content as that source system gives it, the document's own date among it; the documents are not sorted; documents of the two sources are never merged as duplicates; a VIN with no documents gives each source system's group empty, not an error ([DOCVIEWER-FR-005](#docviewer-fr-005) to [DOCVIEWER-FR-007](#docviewer-fr-007)).
- Q: Is the VIN recorded in full when a search is recorded? → A: Yes: the VIN is taken as data that is not sensitive, so it is recorded in full, unmasked; documents' titles, links and bodies stay out of every record ([DOCVIEWER-FR-015](#docviewer-fr-015), Assumptions).
- Q: Does the spec hold how the system bears load — sharing, reusing or limiting requests to the source systems? → A: Only sharing and resting: while a request to a source system for a VIN is on its way, every other search of that VIN waits for its outcome instead of asking that source system again, but in the two cases [DOCVIEWER-FR-025](#docviewer-fr-025) names; a source system that keeps failing is not asked for a while; limiting requests and any measured criterion of scale stay out, as the challenge asks only that scalability be considered, with no number ([DOCVIEWER-FR-025](#docviewer-fr-025), [DOCVIEWER-FR-026](#docviewer-fr-026), Out of Scope).
- Q: What does an error tell the client? → A: Its reason and, where a source system is in question, its name; never anything of the system's insides ([DOCVIEWER-FR-022](#docviewer-fr-022)).
- Q: Are the key entities written now? → A: No: they are to be filled in later (Key Entities).
- Q: How long is a cache served? → A: 10 minutes after it was fetched; an older cache counts as no cache, so a document deleted in a source system is not served for long while that system is down ([DOCVIEWER-FR-013](#docviewer-fr-013), [DOCVIEWER-FR-024](#docviewer-fr-024)).
- Q: Is a source system that keeps failing still asked on every search? → A: No: after 5 failed requests in a row from an instance of the service, that instance does not ask it for 30 seconds, and its cache is served or it is unavailable at once; then it is asked once by each instance of the service, and an answer makes it asked as usual again, a failure rests it 30 seconds more; so it has time to recover while the cache lasts ([DOCVIEWER-FR-026](#docviewer-fr-026), [DOCVIEWER-SC-007](#docviewer-sc-007)).
- Q: Does the user wait for the answer of a search? → A: Yes: a search answers while the user waits, never later, within the times its success criteria set ([DOCVIEWER-SC-001](#docviewer-sc-001), [DOCVIEWER-SC-002](#docviewer-sc-002)).
- Q: What happens when the user cancels a search and searches again? → A: The requests already sent still run to their end and refresh the cache; the new search waits for a request to a source system still on its way instead of asking it again, but in the two cases [DOCVIEWER-FR-025](#docviewer-fr-025) names ([DOCVIEWER-FR-013](#docviewer-fr-013), [DOCVIEWER-FR-025](#docviewer-fr-025)).
- Q: Does an answer state every source system's outcome? → A: No: it names only the source systems unavailable for it, each with the reason; one it does not name answered, or was served from its cache ([DOCVIEWER-FR-010](#docviewer-fr-010)).
- Q: Must the system scale? → A: Later, without hurting itself or the source systems; for now, by sharing requests on their way and resting a source system that keeps failing, with no measured criterion ([DOCVIEWER-FR-025](#docviewer-fr-025), [DOCVIEWER-FR-026](#docviewer-fr-026), Out of Scope).

### Session 2026-12-02

- Q: What is counted of each source system? → A: Each time it yields documents, from itself or from its cache, and each time its request fails, for any reason — how is told by each request sent to it; a request that fails and is served the cache counts both; the time each search and each source system takes is measured; a search refused for its VIN is counted as refused and asks no source system ([DOCVIEWER-FR-016](#docviewer-fr-016), [DOCVIEWER-SC-005](#docviewer-sc-005)).

### Session 2026-12-03

- Q: How does an answer group its documents and tell a cache? → A: By source system: each source system that yields documents has its own group, marked as served from its cache or not, its documents each still naming their source system and the time they were fetched; a source system that yields nothing is named unavailable, apart ([DOCVIEWER-FR-004](#docviewer-fr-004), [DOCVIEWER-FR-014](#docviewer-fr-014)).
- Q: What does a search's record hold of each source system? → A: Only what the requests it sends to the source systems and to the cache tell: each with its outcome and time; a search waiting on another's request holds no request of that source system; counts hold every source system's outcome ([DOCVIEWER-FR-015](#docviewer-fr-015), [DOCVIEWER-FR-016](#docviewer-fr-016), [DOCVIEWER-SC-005](#docviewer-sc-005)).
- Q: Does every outcome of the contract get a command-line example? → A: Every one but the internal fault: no request brings it about on purpose, so the contract keeps its example with no command ([DOCVIEWER-FR-017](#docviewer-fr-017)).
- Q: Does an answer tell what it was searched by? → A: Yes, as every kind of search will: what it searched, a vehicle, and its VIN as searched, in place of the VIN alone ([DOCVIEWER-FR-001](#docviewer-fr-001)).
- Q: What are a source system's last documents, kept 10 minutes, called? → A: Its cache, in every spec; "stored copy" is no longer used ([DOCVIEWER-FR-013](#docviewer-fr-013), [DOCVIEWER-FR-014](#docviewer-fr-014), [DOCVIEWER-FR-024](#docviewer-fr-024)).
- Q: Does every search of a VIN wait for a request to a source system already on its way, whatever happens? → A: No, in two cases a search asks that source system itself: where whether a request is on its way cannot be known, and where its request, held while a rested source system is tried once, is sent after another search of that VIN has asked it; sharing is lost there, never an answer ([DOCVIEWER-FR-025](#docviewer-fr-025), [DOCVIEWER-FR-026](#docviewer-fr-026)).
- Q: Does the code keep the project's guides? → A: It must, for every module but the mocked source systems, and a change made only to keep them changes no answer ([DOCVIEWER-FR-027](#docviewer-fr-027)).
- Q: What does a path that names no search answer? → A: That it was not found, with its reason, as every error; a VIN empty or holding a `/` among them; the contract describes it, with a command-line example ([DOCVIEWER-FR-017](#docviewer-fr-017), [DOCVIEWER-FR-022](#docviewer-fr-022)).
- Q: Does an instance resting a source system wait for a request another instance sent it for the VIN? → A: No: it counts that source system as failed at once, its cache or unavailable, and tells no other instance's search that a request failed, but in the case below ([DOCVIEWER-FR-026](#docviewer-fr-026)).
- Q: While an instance tries a rested source system once, may a search of another instance be told that source system failed though it was not asked? → A: Yes, known and accepted: a search of that instance whose request is held while the trial is on its way, and refused when the trial fails, sends none; a search of another instance waiting on that request for its VIN is then told the source system failed, and serves its cache or names it unavailable, though its own instance would have asked it ([DOCVIEWER-FR-026](#docviewer-fr-026)).

## User Scenarios & Testing *(mandatory)*

### DOCVIEWER Story 1 - Search every document of a vehicle by its VIN (Priority: P1)

**Status**: Done

A member of the dealership staff enters a VIN once. The Document Viewer asks
the Sales System and the Service System at the same time and answers with
every document of that vehicle from both in one answer, grouped by the source
system that holds it.

**Why this priority**: It is the product: a single search over both source systems.
Every other story makes this one more reliable or easier to run.

**Independent Test**: With both mocked source systems answering for a known VIN, one
search returns the documents of both in one answer, grouped by source system, and
takes about as long as the slower source system alone; an invalid VIN is refused
without either source system being asked.

**Acceptance Scenarios**:

1. **Given** both source systems hold documents for a VIN, **When** the user searches that VIN, **Then** one answer holds every document of both source systems, grouped by source system, each carrying its metadata — its source system, its id there, its type, its title, the time it was fetched and a link to open it there — and its content ([DOCVIEWER-FR-001](#docviewer-fr-001), [DOCVIEWER-FR-004](#docviewer-fr-004), [DOCVIEWER-FR-005](#docviewer-fr-005), [DOCVIEWER-SC-003](#docviewer-sc-003)).
2. **Given** each source system takes a known time to answer, **When** the user searches a VIN, **Then** both are asked at the same time and the search takes no longer than the slower of the two plus 300 ms ([DOCVIEWER-FR-003](#docviewer-fr-003), [DOCVIEWER-SC-001](#docviewer-sc-001)).
3. **Given** the VIN is typed in lower case with spaces around it, **When** the user searches it, **Then** it is searched as the same VIN in upper case without the spaces ([DOCVIEWER-FR-002](#docviewer-fr-002)).
4. **Given** a VIN that is not 17 characters long, or holds I, O, Q or a character that is neither letter nor digit, **When** the user searches it, **Then** the search is refused with the reason and neither source system is asked ([DOCVIEWER-FR-002](#docviewer-fr-002), [DOCVIEWER-SC-004](#docviewer-sc-004)).
5. **Given** a valid VIN that neither source system holds documents for, **When** the user searches it, **Then** each source system's group of the answer is empty, not an error ([DOCVIEWER-FR-007](#docviewer-fr-007)).
6. **Given** the mocked source systems hold sample documents for a known set of VINs, **When** the user searches one of them, **Then** the documents of that VIN, and only those, are returned ([DOCVIEWER-FR-008](#docviewer-fr-008)).

---

### DOCVIEWER Story 2 - Keep answering when a source system fails (Priority: P1)

**Status**: Done

When one of the two systems is down, slow or answers with something it cannot
read, the user still gets the documents of the other, and is told which source
system could not be reached, so they know the list is not complete.

**Why this priority**: Two outside systems will fail at times; a search that
fails whole whenever one of them does would make the viewer worse than
opening the system that still works.

**Independent Test**: With one mocked source system set to fail, to answer too slowly
or to answer with something malformed, a search returns the other source system's
documents and names the failed source system as unavailable; with both set to fail,
the search fails, naming both.

**Acceptance Scenarios**:

1. **Given** both source systems answer, **When** the user searches a VIN, **Then** the answer names no source system as unavailable ([DOCVIEWER-FR-010](#docviewer-fr-010)).
2. **Given** the Service System fails and nothing of it is cached for the VIN, **When** the user searches the VIN, **Then** the Sales System's documents are returned and the Service System is named as unavailable, with the reason ([DOCVIEWER-FR-010](#docviewer-fr-010), [DOCVIEWER-FR-011](#docviewer-fr-011)).
3. **Given** the Sales System does not answer within 5 seconds, **When** the user searches a VIN, **Then** it counts as failed and the search answers within 5.5 seconds with the Service System's documents ([DOCVIEWER-FR-009](#docviewer-fr-009), [DOCVIEWER-FR-011](#docviewer-fr-011), [DOCVIEWER-SC-002](#docviewer-sc-002)).
4. **Given** one source system answers with something that cannot be read as documents, **When** the user searches a VIN, **Then** that source system counts as failed and the other's documents are returned ([DOCVIEWER-FR-009](#docviewer-fr-009), [DOCVIEWER-FR-011](#docviewer-fr-011)).
5. **Given** both source systems fail and nothing of either is cached for the VIN, **When** the user searches it, **Then** the search fails with a reason naming both source systems as unavailable ([DOCVIEWER-FR-012](#docviewer-fr-012)).
6. **Given** a mocked source system can be set to answer, fail or answer slowly, **When** it is set to one of these, **Then** searches see that outcome ([DOCVIEWER-FR-008](#docviewer-fr-008)).
7. **Given** any search that fails or is refused, **When** its error is read, **Then** it gives the reason and the name of any source system in question, and nothing of the system's insides ([DOCVIEWER-FR-022](#docviewer-fr-022)).

---

### DOCVIEWER Story 3 - Serve the last known documents of a failed source system (Priority: P2)

**Status**: Done

Each time a source system answers for a VIN, its documents are kept for 10 minutes.
When that source system fails for the same VIN within them, the user gets the kept
documents instead of nothing, marked as possibly out of date with the time they
were fetched.

**Why this priority**: It turns a short failure of a source system into an answer the
user can still work with; it needs Story 2's outcomes to say a cache was used.

**Independent Test**: Search a VIN with both source systems answering; set one to
fail; search again: that source system's documents come back from the cache,
marked as possibly out of date with the time of the first search; more than
10 minutes after the first search, that source system is unavailable instead.

**Acceptance Scenarios**:

1. **Given** a source system answered for a VIN, **When** the same source system fails on a later search of that VIN, **Then** its documents from the earlier answer are returned, its source system marked as served from the cache, and the time each was fetched is given ([DOCVIEWER-FR-013](#docviewer-fr-013), [DOCVIEWER-FR-014](#docviewer-fr-014)).
2. **Given** a source system answered for a VIN twice, with different documents, **When** it fails on a third search, **Then** the documents of the second answer are returned ([DOCVIEWER-FR-013](#docviewer-fr-013)).
3. **Given** a source system answers for a VIN, **When** the user searches it, **Then** its source system is not marked as served from the cache, whatever is cached ([DOCVIEWER-FR-014](#docviewer-fr-014)).
4. **Given** both source systems fail and only one has a cache for the VIN, **When** the user searches it, **Then** the cached documents are returned and the other source system is unavailable; the search does not fail ([DOCVIEWER-FR-011](#docviewer-fr-011), [DOCVIEWER-FR-012](#docviewer-fr-012), [DOCVIEWER-FR-014](#docviewer-fr-014)).
5. **Given** a source system's cache for a VIN was fetched more than 10 minutes ago, **When** that source system fails on a search of the VIN, **Then** the cache is not returned and that source system's outcome is unavailable ([DOCVIEWER-FR-024](#docviewer-fr-024)).
6. **Given** a source system answers for a VIN, **When** the user searches it, **Then** each of its documents carries its metadata — its source system, id, type, title, the time it was fetched and its link — apart from its content ([DOCVIEWER-FR-005](#docviewer-fr-005), [DOCVIEWER-FR-014](#docviewer-fr-014)).
7. **Given** a source system whose documents cannot be fetched for any reason but its time — it fails, answers with something that cannot be read, or anything else goes wrong on its way — **When** the user searches a VIN, **Then** its cache is tried as for any failure, and without one it is named unavailable because its documents could not be fetched; one not answering within 5 seconds is named so ([DOCVIEWER-FR-009](#docviewer-fr-009), [DOCVIEWER-FR-010](#docviewer-fr-010), [DOCVIEWER-FR-013](#docviewer-fr-013)).

---

### DOCVIEWER Story 6 - Ask a source system once for searches of the same VIN at the same time (Priority: P2)

**Status**: Done

When a user cancels a search and searches again, or several users search the
same VIN at once, each source system is asked once: every search that comes
while a request to it for that VIN is on its way waits for that request's
outcome.

**Why this priority**: A user who gives up and retries, or many users on one
vehicle, must not multiply the load on the source systems; the product works
without it.

**Independent Test**: With a mocked source system set to answer after a delay,
run several searches of one VIN at once and cancel one: the source system
receives one request, and every search not cancelled gets its answer.

**Acceptance Scenarios**:

1. **Given** a request to a source system for a VIN is on its way, **When** another search of that VIN comes, **Then** no second request is sent to that source system and both searches get the same outcome from it ([DOCVIEWER-FR-025](#docviewer-fr-025)).
2. **Given** a search was cancelled while its requests were on their way, **When** the user searches the same VIN again, **Then** no new request is sent to a source system still being asked, and its answer is cached as any other ([DOCVIEWER-FR-013](#docviewer-fr-013), [DOCVIEWER-FR-025](#docviewer-fr-025)).
3. **Given** a request to a source system for a VIN is on its way, **When** a search of another VIN comes, **Then** that source system is asked for the other VIN at once ([DOCVIEWER-FR-025](#docviewer-fr-025)).
4. **Given** a shared request does not answer within 5 seconds of when it was sent, **When** the searches waiting for it read its outcome, **Then** each counts that source system as failed ([DOCVIEWER-FR-009](#docviewer-fr-009), [DOCVIEWER-FR-025](#docviewer-fr-025)).

---

### DOCVIEWER Story 7 - Rest a source system that keeps failing (Priority: P2)

**Status**: Done

When a source system fails again and again, the Document Viewer stops asking
it for a while, so it is not flooded while it recovers; searches meanwhile get
its cache, or are told it is unavailable, without waiting for it.

**Why this priority**: Asking a failing system on every search slows each
search by the full wait and loads the system when it can least bear it; with
the cache kept 10 minutes, the source system has that long to recover
before users lose its documents.

**Independent Test**: Set a mocked source system to fail and search 5 times;
the next searches within 30 seconds do not reach it and answer at once with its
cache or with it unavailable; set it to answer and wait 30 seconds: the
next search reaches it once, and later searches reach it as usual.

**Acceptance Scenarios**:

1. **Given** an instance of the service's last 5 requests to a source system failed, **When** a search comes to that instance within 30 seconds of the last failure, **Then** that source system is not asked and its cache is returned, marked as possibly out of date ([DOCVIEWER-FR-014](#docviewer-fr-014), [DOCVIEWER-FR-026](#docviewer-fr-026)).
2. **Given** a source system is not being asked and has no cache for the VIN, or one older than 10 minutes, **When** the VIN is searched, **Then** that source system is unavailable and the search does not wait for it ([DOCVIEWER-FR-024](#docviewer-fr-024), [DOCVIEWER-FR-026](#docviewer-fr-026), [DOCVIEWER-SC-007](#docviewer-sc-007)).
3. **Given** a source system has not been asked for 30 seconds, **When** searches come, **Then** it is asked once by each instance of the service; if it answers, it is asked as usual again; if it fails, it is not asked for 30 seconds more ([DOCVIEWER-FR-026](#docviewer-fr-026)).
4. **Given** a source system failed fewer than 5 requests in a row and then answered, **When** it fails again, **Then** it is still asked on the next search ([DOCVIEWER-FR-026](#docviewer-fr-026)).

---

### DOCVIEWER Story 4 - See how each search and each source system fared (Priority: P3)

**Status**: Done

Whoever runs the viewer can tell, for every search, how long it took and how
each source system answered, and can follow over time how often each source system fails
and how slow it is — without document bodies ever being recorded.

**Why this priority**: It lets a failing or slowing source system be noticed before
users complain; the product works without it.

**Independent Test**: Run searches with both source systems answering, with one
failing and with one served from the cache; each search is recorded with
its outcomes and times, and the counts and timings of each source system match the
searches run.

**Acceptance Scenarios**:

1. **Given** any search of a valid VIN, **When** it ends, **Then** a record of it holds the full VIN, the total time and one id that follows the search across the requests it sends to the source systems, each with its outcome and time; a search refused for its VIN is recorded with nothing of what was typed ([DOCVIEWER-FR-015](#docviewer-fr-015), [DOCVIEWER-SC-005](#docviewer-sc-005)).
2. **Given** a set of searches with known outcomes, **When** the counts are read, **Then** the number of searches by result, of each source system's successes from itself and from its cache, and of its failures, and the time each search took, match them ([DOCVIEWER-FR-016](#docviewer-fr-016)).
3. **Given** any search, **When** its record is read, **Then** it holds no title, link or body of any document ([DOCVIEWER-FR-015](#docviewer-fr-015)).

---

### DOCVIEWER Story 5 - Try every search from its published contract (Priority: P3)

**Status**: Done

A developer who will build a client reads one contract describing the search,
each answer it can give and each error, and runs a ready command-line example
for each outcome against the running service.

**Why this priority**: No user interface is built; the contract and examples
stand in for the client and let a reviewer try the product in minutes. It
comes last so it describes every outcome the other stories add.

**Independent Test**: Following only the contract and its examples, a reader
runs a search that answers, one with an invalid VIN, one with a source system failed
and one served from the cache, and each answers as the contract says.

**Acceptance Scenarios**:

1. **Given** the published contract, **When** a reader looks up the search, **Then** it describes the VIN it takes, the answer with its documents and outcomes, and every error ([DOCVIEWER-FR-017](#docviewer-fr-017)).
2. **Given** the command-line examples, **When** each is run against the running service, **Then** each gives the answer the contract describes for it ([DOCVIEWER-FR-017](#docviewer-fr-017)).

---

### DOCVIEWER Story 8 - Keep the code to the project's guides (Priority: P3)

**Status**: Done

Whoever maintains the Document Viewer reads code that keeps the project's
guides everywhere but in the mocked source systems, and finds each source
system named once for every place the answer groups its documents, so adding
one changes no other place of the answer; no search answers differently.

**Why this priority**: The last quality pass found the code breaking the
guides in places; each breach makes the next change harder to read. The
product works without it.

**Independent Test**: Run the quality pass over the code: it reports no
breach of a guide; every test of Stories 1 to 7 passes as before.

**Acceptance Scenarios**:

1. **Given** the code of the Document Viewer, the mocked source systems left out, **When** it is checked against every guide that applies to it, **Then** no breach is found ([DOCVIEWER-FR-027](#docviewer-fr-027)).
2. **Given** a search of any outcome, **When** it runs after the change, **Then** it answers as it did before, and the published contract describes the same answers ([DOCVIEWER-FR-004](#docviewer-fr-004), [DOCVIEWER-FR-017](#docviewer-fr-017), [DOCVIEWER-FR-027](#docviewer-fr-027)).
3. **Given** the source systems the Document Viewer knows, **When** the answer's groups and its unavailable source systems are read in the contract, **Then** each is keyed by the name of one of those source systems, named in one place ([DOCVIEWER-FR-004](#docviewer-fr-004), [DOCVIEWER-FR-027](#docviewer-fr-027)).

---

### Edge Cases

- VIN in lower case or with surrounding spaces — searched as the same VIN in upper case ([DOCVIEWER-FR-002](#docviewer-fr-002)).
- VIN of the wrong length, or holding I, O, Q or a sign — refused with the reason, no source system asked ([DOCVIEWER-FR-002](#docviewer-fr-002)).
- VIN with a wrong check digit — accepted; the check digit is not checked ([DOCVIEWER-FR-002](#docviewer-fr-002)).
- Valid VIN no source system knows — each source system's group empty, no source system named as unavailable ([DOCVIEWER-FR-007](#docviewer-fr-007), [DOCVIEWER-FR-010](#docviewer-fr-010)).
- A source system answers after 5 seconds — counted as failed; its late answer is ignored ([DOCVIEWER-FR-009](#docviewer-fr-009)).
- A source system answers with something that cannot be read as documents — counted as failed ([DOCVIEWER-FR-009](#docviewer-fr-009)).
- One source system fails, nothing cached — the other's documents, the failed one unavailable ([DOCVIEWER-FR-011](#docviewer-fr-011)).
- One source system fails, a cache kept — the cache, marked possibly out of date with its time ([DOCVIEWER-FR-014](#docviewer-fr-014)).
- One source system fails, its cache fetched more than 10 minutes ago — no cache; the failed one unavailable ([DOCVIEWER-FR-024](#docviewer-fr-024)).
- A search of a VIN while a request to a source system for it is on its way — waits for that request, no second request ([DOCVIEWER-FR-025](#docviewer-fr-025)).
- A search cancelled by the client — its requests already sent still run, and their answers are cached ([DOCVIEWER-FR-013](#docviewer-fr-013)).
- An instance's last 5 requests to a source system failed — that instance does not ask it for 30 seconds; its cache or unavailable, at once ([DOCVIEWER-FR-026](#docviewer-fr-026)).
- An instance resting a source system, while another instance's request to it for the VIN is on its way — counted as failed at once, its cache or unavailable; no wait for the other's request ([DOCVIEWER-FR-026](#docviewer-fr-026)).
- A path that names no search, a VIN empty or holding a `/` among them — answered as not found, with the reason ([DOCVIEWER-FR-017](#docviewer-fr-017), [DOCVIEWER-FR-022](#docviewer-fr-022)).
- Whether a request to a source system for a VIN is on its way cannot be known — each search asks that source system itself ([DOCVIEWER-FR-025](#docviewer-fr-025)).
- Both fail, nothing cached — the search fails, naming both ([DOCVIEWER-FR-012](#docviewer-fr-012)).
- The same document id in both source systems — two documents, one per system, never merged ([DOCVIEWER-FR-004](#docviewer-fr-004)).

## Requirements *(mandatory)*

### Functional Requirements

**Search**

- <a id="docviewer-fr-001"></a>**DOCVIEWER-FR-001**: The system MUST take one VIN per search and answer with the documents of that vehicle, and with what it was searched by — a vehicle, and its VIN as searched — as every kind of search answers.
- <a id="docviewer-fr-002"></a>**DOCVIEWER-FR-002**: The system MUST trim spaces around the VIN and ignore its case, accept it only when it is exactly 17 letters and digits with none of I, O or Q, without checking its check digit, and refuse any other with the reason, asking no source system.

**Aggregation**

- <a id="docviewer-fr-003"></a>**DOCVIEWER-FR-003**: The system MUST ask the Sales System and the Service System for the VIN at the same time, not one after the other.
- <a id="docviewer-fr-004"></a>**DOCVIEWER-FR-004**: The system MUST answer with the documents of both source systems in one answer, grouped by the source system that yields them, never merging a document of one with a document of the other.
- <a id="docviewer-fr-005"></a>**DOCVIEWER-FR-005**: Each document in the answer MUST carry its metadata — its source system, its id in that source system, its type, its title, the time it was fetched from that source system and a link to open it there — and that source system's own content, as it gives it.
- <a id="docviewer-fr-007"></a>**DOCVIEWER-FR-007**: A valid VIN neither source system holds documents for MUST be answered with each source system's group empty, not an error.

**Source systems**

- <a id="docviewer-fr-008"></a>**DOCVIEWER-FR-008**: The Sales System and the Service System MUST be mocked, each holding sample documents for a known set of VINs, and each MUST be settable to answer, to fail, to answer after a chosen delay or to answer with something malformed.

**Reliability**

- <a id="docviewer-fr-009"></a>**DOCVIEWER-FR-009**: A source system that does not answer within 5 seconds, or whose documents cannot be fetched for any other reason — it fails, answers with something that cannot be read as documents, or anything else goes wrong on its way — MUST count as failed for that search.
- <a id="docviewer-fr-010"></a>**DOCVIEWER-FR-010**: Every answer MUST name each source system unavailable for it, with the reason: that it did not answer within 5 seconds, or that its documents could not be fetched; a source system it does not name answered, or was served from its cache ([DOCVIEWER-FR-014](#docviewer-fr-014)).
- <a id="docviewer-fr-011"></a>**DOCVIEWER-FR-011**: When one source system fails, the system MUST still answer with the documents it has from the other.
- <a id="docviewer-fr-012"></a>**DOCVIEWER-FR-012**: When neither source system yields documents — neither answered nor has a cache — the search MUST fail with a reason naming both as unavailable.
- <a id="docviewer-fr-013"></a>**DOCVIEWER-FR-013**: Each time a source system answers for a VIN, the system MUST cache that answer's documents for that source system and VIN, in place of the cache kept before, even when the search that asked was cancelled.
- <a id="docviewer-fr-014"></a>**DOCVIEWER-FR-014**: When a source system fails and its documents are cached for the VIN, the system MUST answer with that cache, its source system marked as served from the cache, possibly out of date, each document with the time it was fetched; a source system that answered MUST never be marked so.
- <a id="docviewer-fr-024"></a>**DOCVIEWER-FR-024**: A cache fetched more than 10 minutes before the search MUST count as no cache: it MUST never be returned, and that source system MUST be unavailable.
- <a id="docviewer-fr-025"></a>**DOCVIEWER-FR-025**: While a request to a source system for a VIN is on its way, every other search of that VIN MUST wait for that request's outcome instead of sending another request to that source system, but in two cases, where the search asks that source system itself: where whether a request is on its way cannot be known, and where its request, held while a rested source system is tried once ([DOCVIEWER-FR-026](#docviewer-fr-026)), is sent after another search of that VIN has asked it.
- <a id="docviewer-fr-026"></a>**DOCVIEWER-FR-026**: After 5 requests in a row from an instance of the service to a source system fail, that instance MUST not ask that source system for 30 seconds, counting it as failed for every search it serves meanwhile, without waiting for a request another instance sent it, and telling no other instance's search that a request failed, but where its request held while it is tried once is refused as the trial fails, which a search of another instance waiting on that request is told as a failure; it MUST then ask it once, asking it as usual again if it answers and not asking it for 30 seconds more if it fails.

**Errors**

- <a id="docviewer-fr-022"></a>**DOCVIEWER-FR-022**: An error MUST give its reason and the name of any source system in question, and MUST never show anything of the system's insides.

**Observability**

- <a id="docviewer-fr-015"></a>**DOCVIEWER-FR-015**: The system MUST record each search of a valid VIN with the full VIN, the total time and one id that follows the search across the requests it sends to the source systems and the cache, each with its outcome and time, and a search refused for its VIN with nothing of what was typed; it MUST never record a document's title, link or body.
- <a id="docviewer-fr-016"></a>**DOCVIEWER-FR-016**: The system MUST count searches by result, each source system's successes by where its documents came from — itself or its cache — and its failures, and measure the time each search takes, readable while it runs; the time each source system takes is read from the requests sent to it.

**Contract**

- <a id="docviewer-fr-017"></a>**DOCVIEWER-FR-017**: The system MUST publish a contract describing the search, every answer and every error it gives, with a command-line example for each outcome that runs against the running service, but the internal fault, which no request brings about on purpose.

**Maintainability**

- <a id="docviewer-fr-027"></a>**DOCVIEWER-FR-027**: The code of the Document Viewer, but the mocked source systems, MUST keep the project's guides that apply to it, and a change made only to keep them MUST change no answer nor the contract.

### Key Entities *(include if the product holds data)*

- [NEEDS CLARIFICATION: the key entities are to be filled in later.]

## Success Criteria *(mandatory)*

### Measurable Outcomes

- <a id="docviewer-sc-001"></a>**DOCVIEWER-SC-001**: With both source systems answering, a search takes no longer than the slower of the two plus 300 ms.
- <a id="docviewer-sc-002"></a>**DOCVIEWER-SC-002**: With one source system not answering at all, a search answers within 5.5 seconds.
- <a id="docviewer-sc-003"></a>**DOCVIEWER-SC-003**: 100% of the documents in an answer name their source system.
- <a id="docviewer-sc-004"></a>**DOCVIEWER-SC-004**: An invalid VIN is refused within 100 ms, with 0 requests to either source system.
- <a id="docviewer-sc-005"></a>**DOCVIEWER-SC-005**: 100% of searches of a valid VIN leave a record with their VIN and the trace of the requests they send.
- <a id="docviewer-sc-007"></a>**DOCVIEWER-SC-007**: A source system not being asked adds no more than 300 ms to a search.

## Assumptions

- Anyone who can reach the service may search; who may search is not checked.
- The two source systems answer by VIN, and the link each gives to a document opens it in that source system.
- Dates are given and ordered in UTC.
- A VIN is taken as data that is not sensitive: it names a vehicle, and is printed on it for anyone to read; it is recorded unmasked. The documents, which name customers, are what is kept out of records.
- The sample documents cover a few known VINs, enough to show every outcome.
- One search serves one dealership; documents are not split by dealership.
- A change of a source system's schema is not yet answered in a way older clients can still read ([DOCVIEWER-FR-005](#docviewer-fr-005)).

## Out of Scope

- A user interface; the client side is stubbed by the contract and its examples ([DOCVIEWER-FR-017](#docviewer-fr-017)).
- Connecting to real Sales or Service systems.
- Uploading, editing or deleting documents.
- Showing a document's body; the answer links to it in its source system.
- Sorting, filtering or paging the documents, or grouping them but by source system; a search answers with every document of the VIN at once.
- Checking the VIN's check digit.
- Backward compatibility of a document's source data across schema versions; in this phase each source system's data has one version.
- Signing in and permissions.
- Limiting requests to the source systems under load, and any measured criterion of scale.
- The System Design Document, the README with its AI Collaboration Narrative, and the video: deliverables of the challenge, not features of the product.
