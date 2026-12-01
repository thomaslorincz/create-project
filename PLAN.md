# Self-driving create-project

The goal: every new project starts from current dependencies, current tools and my latest
learnings, without me having to remember to update this repo. Bots propose changes, CI decides
whether they're safe, and I only review the changes that need judgement.

## How it fits together

```text
Changes come from:
  weekly   dependencies.yml   minor/patch bumps           → bot/dependencies   (auto-merges)
                              each major bump, by Claude  → bot/major-<group>  (I review)
  monthly  stack-review.yml   stack + Claude Code changes → PR and/or issue    (I review)
  any project  /upstream      a learning from a project   → PR                 (I review)
  me       @claude on an issue or PR                      → PR                 (I review)

Every PR:      ci.yml (fmt, lint, typecheck, smoke) + claude-review.yml on code changes
After merging: release.yml → bot/release (version bump + notes, auto-merges) → npm publish
Using it:      bun create @thomaslorincz/project warns and offers to switch if it's out of date
```

## Principles

- **The smoke test is the gate.** Anything that merges without me reading it has passed
  `bun run smoke`, which scaffolds every variant, runs its checks, tests and build, does a deploy
  dry run and makes real requests to the running Worker
- **Only mechanical changes auto-merge.** Minor/patch dependency bumps and release PRs merge
  themselves when CI passes. Major bumps, Claude-written code and rule changes wait for me
- **Same 7-day rule as the generated projects.** Nothing is bumped to a version published in the
  last 7 days, matching `minimumReleaseAge` in the generated `bunfig.toml`
- **Rules are merged by judgement, not synced by script.** `/upstream` and the stack review open
  PRs that Claude wrote. There is no tooling that copies rules between projects
- **Public repo.** Anything that comes from a work project is stripped of names and specifics
  before it lands here

## Pieces

### 1. CI for this repo — `ci.yml`

Runs `fmt:check`, `lint`, `typecheck` and `smoke` on every PR and on pushes to `master`. Its
`Checks` job is the required status check that auto-merge waits for.

### 2. Dependency bumps — `scripts/deps.ts` + `dependencies.yml`

- Every pinned version the templates use lives in [`src/templates/versions.json`](src/templates/versions.json):
  npm packages (including the shadcn CLI), GitHub Actions, and the Workers compatibility date
- `bun run deps` reports what's out of date. `bun run deps --write` applies the minor/patch
  updates to `versions.json`, this repo's `package.json` (devDependencies and the Bun version) and
  the Actions in `.github/workflows/`
- The compatibility date follows the `workerd` version that the pinned `wrangler` ships with, so
  it's always a date the local runtime supports
- Weekly, `dependencies.yml` applies the minor/patch updates and runs the smoke test. If it passes,
  it opens `bot/dependencies` with auto-merge on. If it fails, Claude fixes the templates and the PR
  waits for review instead
- Each major bump (grouped with the packages that move together, like `react` and `react-dom`) is
  handed to Claude, which reads the migration guide, updates the template code and opens a
  `bot/major-<group>` PR for review. CLAUDE.md asks for exactly this check on majors, which a
  plain bump bot can't do

Why not Renovate or Dependabot: they can't see versions inside the template code, can't derive the
compatibility date or update the Actions in the generated workflow, and can't hand a failing bump
to Claude.

### 3. Releases — `scripts/release.ts` + `release.yml`

- On every push to `master`, if `src/` changed since the last release, the workflow opens or
  updates `bot/release`, which bumps `package.json` and lists the merged PRs. It auto-merges once
  CI passes
- The bump is a patch by default. A merged PR labelled `release:minor` or `release:major` raises it
- When `package.json` holds a version that isn't on npm yet, the workflow publishes it with npm
  trusted publishing (OIDC, no npm token, with provenance), tags it and creates a GitHub release
- Nothing pushes to `master` directly, so branch protection stays on

### 4. Running the latest version — CLI update check

On startup the CLI asks npm for the latest version. If it's behind, it says so and, in a terminal,
offers to re-run the latest version through `bunx` with the same arguments. Set
`CREATE_PROJECT_SKIP_UPDATE_CHECK=1` to skip it.

### 5. A smoke test that runs the app

Besides checks, tests, build and the deploy dry run, the smoke test starts `wrangler dev` on the
built project and checks the API, the frontend and SPA routing respond. Bot PRs are only as safe
as this test.

### 6. Non-web projects — `--kind minimal`

A Bun + TypeScript project with oxlint, oxfmt, `bun test`, CI, the install hardening and the
Claude setup, without the frontend and backend. The web-specific parts of `CLAUDE.template.md`
moved to their own files, the same way `styling-*.md` works, so non-web projects get the shared
rules and none of the React or database ones.

### 7. Learnings flow back — `/upstream`

Every generated project has an `/upstream` skill. When something learned in a project would help
every new project (a rule, a settings change, a template fix), `/upstream` drafts the change against
this repo, removes anything project- or employer-specific, runs this repo's checks and, after I
confirm, opens a PR. The generated `CLAUDE.md` tells Claude to suggest it.

### 8. Claude in the repo

- `claude.yml`: mention `@claude` on an issue or PR and Claude works on it. Filing an issue and
  tagging Claude is the quickest way to change the template
- `claude-review.yml`: reviews PRs that touch `src/` or `scripts/` for bugs, broken template
  escaping, and drift between the generated code and the rules in `CLAUDE.template.md`
- `stack-review.yml`: monthly, Claude reads the release notes of each tool in the stack and the
  Claude Code changelog, compares them to the templates and opens a PR for clear improvements
  (new recommended config, deprecated patterns, new Claude Code settings worth adopting) and an
  issue for judgement calls

## Status

| Piece                      | PR  |
| -------------------------- | --- |
| This plan                  | #1  |
| 1. CI                      | #2  |
| 2. Dependency bumps        | #3  |
| 3. Releases                | #4  |
| 4. CLI update check        | #5  |
| 5. Smoke test runs the app | #6  |
| 6. `--kind minimal`        | #7  |
| 7. `/upstream`             | #8  |
| 8. Claude workflows        | #9  |

## Setup I have to do

Step by step in [`docs/automation-setup.md`](docs/automation-setup.md): a `BOT_TOKEN` secret so
bot PRs trigger CI, a Claude token secret and the Claude GitHub App, npm trusted publishing for
`release.yml`, allowing auto-merge, and a ruleset that requires the `Checks` status check on
`master`.

## Later

- Scheduled Claude task that reads my recent projects' `CLAUDE.md` changes and suggests upstreaming
  them, for learnings I forgot to `/upstream`
- Test the generated `checks.yml` workflow itself (for example with `act`) so Action bumps in the
  template are covered too
- More `--kind` variants as I start projects that need them (a CLI, a library published to npm)
