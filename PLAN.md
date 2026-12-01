# Self-driving create-project

The goal: every new project starts from current dependencies, current tools and my latest
learnings, without me having to remember to update this repo. Bots propose changes, CI decides
whether they're safe, and I only review the changes that need judgement.

## How it fits together

```text
 weekly: dependencies.yml ──► bot/dependencies PR (minor/patch) ──auto-merge──┐
                         └──► bot/major-<group> PRs (Claude migrates) ──review─┤
 monthly: stack-review.yml ─► Claude PR/issue with stack and Claude Code changes ┤
 any project: /upstream ────► PR with a learning from that project ────review──┤
 me: @claude on an issue/PR ► Claude works on it ─────────────────────review──┤
                                                                               ▼
                                     ci.yml (fmt, lint, typecheck, smoke) on every PR
                                     claude-review.yml on template changes
                                                                               │
                                                                     merge to master
                                                                               ▼
 release.yml ──► bot/release PR (version bump + notes) ──auto-merge──► npm publish
                                                                               ▼
 bun create @thomaslorincz/project ──► warns and offers to switch if it isn't the latest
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

## Setup I have to do

See the PR descriptions. In short: a `BOT_TOKEN` secret so bot PRs trigger CI, a Claude token
secret and the Claude GitHub App, npm trusted publishing for `release.yml`, allowing auto-merge
and a ruleset that requires the `Checks` status check on `master`.

## Later

- Scheduled Claude task that reads my recent projects' `CLAUDE.md` changes and suggests upstreaming
  them, for learnings I forgot to `/upstream`
- Test the generated `checks.yml` workflow itself (for example with `act`) so Action bumps in the
  template are covered too
- More `--kind` variants as I start projects that need them (a CLI, a library published to npm)
