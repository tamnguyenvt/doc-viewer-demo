# Manifest

How work on a story or a bug fix is carried out and finished in this
repository. Read by /sdd-plan, /sdd-implement, /sdd-bug-fix and /sdd-finish;
changed only by asking the user.

## Specs

- **Document language**: English
- **Folder**: `specs`
- **Quality cross-check**: every 1000 stories — in effect never added by /sdd-plan; /sdd-quality is run by hand
- **Decision records**: `specs/ADR.md`
- **Architecture notes**: `specs/architecture-notes.md`
- **Feature list**: `specs/features.md`
- **Architecture overview**: `specs/architecture.md`

## Working

- **Worktree**: main — every story in the main worktree, on its own branch
- **Order**: linear — one story at a time, in plan.json order
- **Development branch**: `develop`
- **Ceiling**: 1000000 changed lines per change, generated files and comment lines not counted
- **Branches**: phase branch `phase/<key>`, started from `develop`; story branch `story/<key>-<n>` started from it; a bug fix on `fix/<slug>` from the development branch

## Talking

- **Conversation**: short — a gate says only what it asks; what changed is never listed, the user reads the code and asks
- **Review**: auto — each `nit` is fixed wherever its fix reaches and written to the handoff note with its fix, the change verified and reviewed again, for three rounds of fixing at most, each `nit` left after the third written there unfixed; a `q` is handled as in quick: a `q` whose answer changes no FR, scenario or out of scope and touches only the changed files is settled and written to the handoff note, every other `q` is asked

## Committing

- **While working**: unstaged — leave every change unstaged until the story or fix is finished; the user stages what they have read, and /sdd-finish commits
- **Message**: Conventional Commits — `<type>(<scope>): <summary>`, e.g. `feat(core): …`, `fix: …`
- **Handoff notes**: committed — a story's handoff note is committed with its work, so another machine resumes from it; with **While working** unstaged, it waits in the working tree with the rest of the work
- **Co-Authored-By**: yes — end each commit with the agent's Co-Authored-By line

## Finishing

- **Story**: squash-merge into its phase branch `phase/<key>`
- **Phase**: merge `phase/<key>` into `develop` with `--no-ff`, then `develop`; a bug fix `fix/<slug>` is squash-merged into `develop`
- **Pull request**: none
- **Branch after finishing**: local and remote — delete the landed story or fix branch locally and on the remote
