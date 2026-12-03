# Quality

The checklist /sdd-quality checks against, item by item. Add, change or drop
items as this project needs; each must be one a pass can find passing or
failing.

## Code against the stories

- Every scenario of a `Done` story is held by a test that would fail without
  it, or by the run its evidence in `plan.json` names. Excluded: the internal
  fault needs no test.
- Every test and static check the project defines passes, twice in a row,
  none skipped.
- The code of each `Done` story does what its FR say, and no later change
  bent an FR it cites.
- No code does what no FR asks for, and nothing an out of scope excludes is
  built.
- The code keeps the guides that apply to it; the mocked source systems'
  modules are left out.

## Specs against each other

- **Consistent** — a term means one thing in every spec, and one thing has
  one term.
- **Complete** — every FR is cited by a story, every scenario cites an FR or
  SC and can be tested, every edge case is answered by an FR, every SC has a
  number to measure.
- **No conflict** — no two FR, stories, clarifications, assumptions or out
  of scope lines contradict each other, in one spec or across specs.
- **Roadmap** — every dependency in `plan.json` is borne out by the stories,
  and `check` passes.
- **Format** — every spec keeps the spec format of the charter's
  `sdd-spec-format` guide.

<!-- Add the checks this project needs, under either heading or one of your
own: one line each, something a pass can find passing or failing — "Every
endpoint checks the caller's role", "No query is built by string
concatenation". The quality pass writes its report under `## Last pass` below
this comment; leave that section to it. -->

## Last pass

**Date**: 2026-12-03 — on request, at `1d9edb8` on `phase/doc-viewer`,
amended to `b75287b`

**Grade**: D — two or more violations. Graded F at first, for `pnpm lint`;
the README formatting behind it was fixed in `b75287b`, and lint then passed
twice.

### Code against the stories

- **Every scenario of a `Done` story is held** — pass. [DOCVIEWER Story 2](spec-doc-viewer.md#docviewer-story-2---keep-answering-when-a-source-system-fails-priority-p1)
  scenario 7 has no test of the internal fault (500); the user decided it
  needs none, so it is no violation.
- **Every test and static check passes twice, none skipped** — pass, after
  the fix. `pnpm lint` failed on both runs at `1d9edb8` (`README.md format`,
  `README.md:183-189`); at `b75287b` it passed twice. `pnpm test` 116/116
  (6 suites), `pnpm typecheck`, `pnpm lint:deps` pass on both runs.
- **The code does what its FR say** — fail
  - [DOCVIEWER-FR-025](spec-doc-viewer.md#docviewer-fr-025) ("every other search of that VIN MUST wait"): where the
    request lock cannot be reached, a search sends its own request
    (`src/module/doc-viewer/app/searching-documents.use-case.ts:219-226`, `:297-311`),
    held by tests at `searching-documents.use-case.test.ts:1137` and `:1160`;
    and a call held on a breaker's trial may outlive its lock, so another
    search of the VIN sends one more request — known, the user's call in
    `specs/architecture-notes.md` NOTE-002. The spec does not say either.
- **No code beyond an FR, nothing out of scope built** — pass
- **The code keeps the guides that apply** — fail
  - hexagonal-architecture: the use case sets its own timer, not through
    `ForReadingClock` (`searching-documents.use-case.ts:342`, `:385`).
  - hexagonal-naming: `CircuitBreakerFactory` is no domain factory with a
    static `create` (`circuit-breaker.lib.ts:58`) — to be renamed
    `MemoizedCircuitBreakers`; the kernel's `module.ts` exports neither `z`,
    `dto` nor `groupByType` (`src/module/shared/module.ts:2`).
  - Not violations, by the user's decision: `Vin` named a value object
    though no model holds it
    (`src/module/doc-viewer/domain/models/source-document/vin.value-object.ts:7`);
    the bare verbs `execute` and `fetch`, which hexagonal-naming now allows;
    the plain `z.object` fields nested in the search's DTO
    (`src/module/doc-viewer/app/port/in/doc-viewer.dto.ts:4`, `:13`, `:22`, `:32`),
    which are no models; the mocked source systems, which the checklist now
    leaves out.
  - driven-port-speaks-its-adapter: the Sales and Service ports hand over
    `RawSourceDocument`, named after the domain's model, not after what each
    API gives (`src/module/doc-viewer/app/port/out/fetching-source-api.port.ts:2`,
    `fetching-sale-api.port.ts:12`, `fetching-service-system-api.port.ts:12`).
  - no-single-word-naming: `problems`
    (`src/module/shared/infra/in-memory/in-memory-reporter.adapter.ts:4`);
    `metadata` and `content` for unchecked values beside the checked
    `metadata` (`src/module/doc-viewer/domain/models/source-document/source-document.factory.ts:33`).
  - name-like-the-files-before-it: a VIN as text is `vin` in the two API
    ports (`fetching-sale-api.port.ts:12`, `fetching-service-system-api.port.ts:12`),
    `vinText` everywhere else.
  - Not a violation, for the user: hexagonal-architecture's text says code
    outside a module imports only its `module.ts` and `infra.ts`, while its
    table and `.dependency-cruiser.cjs` let modules import `shared/` deeply.

### Specs against each other

- **Consistent** — fail
  - One thing, two terms: a source system's kept documents are "its stored
    copy" ([DOCVIEWER-FR-010](spec-doc-viewer.md#docviewer-fr-010), [DOCVIEWER-FR-014](spec-doc-viewer.md#docviewer-fr-014), [DOCVIEWER-FR-016](spec-doc-viewer.md#docviewer-fr-016),
    [DOCVIEWER-FR-024](spec-doc-viewer.md#docviewer-fr-024)) and "its cache" ([DOCVIEWER-FR-015](spec-doc-viewer.md#docviewer-fr-015), [DOCVIEWER Story 4](spec-doc-viewer.md#docviewer-story-4---see-how-each-search-and-each-source-fared-priority-p3)
    scenario 2, Clarifications Session 2026-12-02).
  - [DOCVIEWER Story 1](spec-doc-viewer.md#docviewer-story-1---search-every-document-of-a-vehicle-by-its-vin-priority-p1) tells of "one list of every document", where its
    scenario 1 and [DOCVIEWER-FR-004](spec-doc-viewer.md#docviewer-fr-004) group the documents by source system.
- **Complete** — pass. Key Entities keeps one `[NEEDS CLARIFICATION]`, which
  blocks no story.
- **No conflict** — pass
- **Roadmap** — fail. `check` passes.
  - [DOCVIEWER Story 4](spec-doc-viewer.md#docviewer-story-4---see-how-each-search-and-each-source-fared-priority-p3) depends on Story 2 alone, but its scenario 2 counts a
    source system's successes from its stored copy, which [DOCVIEWER Story 3](spec-doc-viewer.md#docviewer-story-3---serve-the-last-known-documents-of-a-failed-source-priority-p2)
    brings.
  - [DOCVIEWER Story 5](spec-doc-viewer.md#docviewer-story-5---try-every-search-from-its-published-contract-priority-p3) says it comes last, to describe every outcome the other
    stories add, but depends on [DOCVIEWER Story 3](spec-doc-viewer.md#docviewer-story-3---serve-the-last-known-documents-of-a-failed-source-priority-p2) alone.
- **Format** — fail
  - The clarifications above `### Session 2026-12-02` sit under no
    `### Session yyyy-mm-dd` heading.
  - An HTTP status, "the internal fault (500)", is named in [DOCVIEWER-FR-017](spec-doc-viewer.md#docviewer-fr-017)
    and in the clarification of Session 2026-12-03: an implementation detail.

### Since the pass

- Fixed in the spec by /sdd-plan, 2026-12-03: one term, "cache", in place
  of "stored copy"; [DOCVIEWER Story 1](spec-doc-viewer.md#docviewer-story-1---search-every-document-of-a-vehicle-by-its-vin-priority-p1) no longer tells of one list;
  [DOCVIEWER Story 4](spec-doc-viewer.md#docviewer-story-4---see-how-each-search-and-each-source-fared-priority-p3) depends on [DOCVIEWER Story 3](spec-doc-viewer.md#docviewer-story-3---serve-the-last-known-documents-of-a-failed-source-priority-p2), [DOCVIEWER Story 5](spec-doc-viewer.md#docviewer-story-5---try-every-search-from-its-published-contract-priority-p3) on
  [DOCVIEWER Story 4](spec-doc-viewer.md#docviewer-story-4---see-how-each-search-and-each-source-fared-priority-p3), 6 and 7; "(500)" dropped; [DOCVIEWER-FR-025](spec-doc-viewer.md#docviewer-fr-025) now says the
  two cases where a search asks a source system itself, as the code does.
- Not violations, by the user's decision: the clarifications under no
  `### Session` heading; `RawSourceDocument` handed over by both API ports,
  which driven-port-speaks-its-adapter now allows.
- The guide breaches left in the code are [DOCVIEWER Story 8](spec-doc-viewer.md#docviewer-story-8---keep-the-code-to-the-projects-guides-priority-p3)'s.
