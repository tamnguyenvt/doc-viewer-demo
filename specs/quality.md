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

**Date**: 2026-12-03 — on request, at `ed2dcc4` on `phase/doc-viewer`, with
the fixes of the two passes before it not yet committed

**Grade**: A — no violation, no warning. The pass found one warning, fixed the
same day.

### Code against the stories

- **Every scenario of a `Done` story is held** — pass. Not violations: Story 2
  scenario 7's internal fault, by the user's decision; the trace of Story 4
  scenario 1, Story 4 scenario 3 over Elastic APM and Story 6's sharing across
  two instances over Redis, each held by the manual run its evidence in
  `plan.json` names.
- **Every test and static check passes twice, none skipped** — pass.
  `pnpm test` 125/125 (7 suites), `pnpm lint`, `pnpm typecheck`,
  `pnpm lint:deps` pass on both runs; no test skipped or focused; `check`
  passes.
- **The code does what its FR say** — pass. The half-open case where a search
  of another instance is told a source system failed unasked is now said by
  [DOCVIEWER-FR-026](spec-doc-viewer.md#docviewer-fr-026) and NOTE-002, known and accepted by the user.
- **No code beyond an FR, nothing out of scope built** — pass
- **The code keeps the guides that apply** — pass. No code changed since the
  pass before; it stands as that pass found it.

### Specs against each other

- **Consistent** — pass. Warning: the architecture documents, no specs,
  still say "stored copy" where the specs say "cache":
  `specs/architecture.md:60`, `:103`, `:124`, `:178`, and NOTE-001 in
  `specs/architecture-notes.md:18`, `:20`. Fixed after the pass, on the
  user's word: each now says "cache".
- **Complete** — pass. Key Entities keeps one `[NEEDS CLARIFICATION]`, which
  blocks no story.
- **No conflict** — pass
- **Roadmap** — pass. `check` passes; every dependency is borne out.
- **Format** — pass. The clarifications under no `### Session` heading are no
  violation, by the user's decision.
