# Automation setup

One-time setup for the workflows described in [PLAN.md](../PLAN.md). Until each step is done,
the workflow that needs it fails or skips that step, and nothing else is affected.

## 1. Repository settings

**Settings → General → Pull Requests**

- Turn on **Allow auto-merge**
- Turn on **Automatically delete head branches**

**Settings → Rules → Rulesets → New ruleset → New branch ruleset**

- Name: `master`. Enforcement status: **Active**
- Target branches: **Include default branch**
- Turn on **Require status checks to pass**, and add the `Checks` check (from GitHub Actions).
  The check only appears in the picker after CI has run once, which it has on the open PRs
- Turn on **Block force pushes**
- Bypass list: leave it empty

`scripts/open-pr.ts` only turns on auto-merge when `master` requires a status check, so bot PRs
can't merge before CI passes. Without a bypass, direct pushes to `master` are rejected too, because
a new commit hasn't passed `Checks` yet, so every change goes through a PR. If you want to keep
pushing directly, add **Repository admin** to the bypass list. Bot PRs still wait for CI, but your
own pushes skip it.

## 2. `BOT_TOKEN` secret

PRs and pushes made with a workflow's own `GITHUB_TOKEN` don't start other workflows, so bot PRs
would never run CI. The bots use a token of yours instead.

1. GitHub → Settings → Developer settings → **Fine-grained personal access tokens** → Generate new
2. Repository access: **Only select repositories** → `create-project`
3. Repository permissions:
   - **Contents**: Read and write
   - **Pull requests**: Read and write
   - **Issues**: Read and write (labels, and the stack review's issue)
   - **Workflows**: Read and write (the dependency bot updates Action versions in `.github/workflows/`)
4. Set an expiry and a reminder to renew it. When it expires, the bot jobs fail at checkout
5. Repo → Settings → Secrets and variables → Actions → **New repository secret**: `BOT_TOKEN`

Bot PRs are opened as you and their commits are authored by `github-actions[bot]`.

## 3. Claude

1. Install the Claude GitHub App on this repository: run `/install-github-app` in Claude Code, or
   install https://github.com/apps/claude. The workflows authenticate as it through OIDC, so its
   comments appear as `claude[bot]`
2. Add one repository secret:
   - `CLAUDE_CODE_OAUTH_TOKEN`: from `claude setup-token`. Uses a Pro or Max subscription
   - or `ANTHROPIC_API_KEY`: pay per use from the Claude Console

   Use a personal account for this personal repo. The workflows pass both secrets, and whichever
   is set is used

What uses it, roughly:

- `claude-review.yml`: every non-draft PR that changes `src/`, `scripts/` or workflows, except
  release and minor/patch dependency PRs. Each push to a PR cancels the previous review
- `dependencies.yml`: once per major update group, and when a minor/patch update breaks the
  smoke test
- `stack-review.yml`: monthly
- `claude.yml`: when you mention `@claude`

## 4. npm trusted publishing

1. npmjs.com → `@thomaslorincz/create-project` → **Settings** → **Trusted Publisher** →
   **GitHub Actions**
2. Organization or user: `thomaslorincz`. Repository: `create-project`. Workflow filename:
   `release.yml`. Environment: leave empty
3. Optional, once a release has gone out this way: under **Publishing access**, choose **Require
   two-factor authentication and disallow tokens**, so only the workflow can publish

## 5. First runs

1. Merge the stack in order (#1 → #9) with **Rebase and merge** or **Create a merge commit**.
   Squash would make each next PR's diff include the previous PR's commits
2. After the merge to `master`, `release.yml` opens **Release v0.4.0** (#5, #7 and #8 are labelled
   `release:minor`). Once `Checks` passes it merges itself, and the next run publishes to npm
3. Actions → **Dependencies** → **Run workflow**. The last local dry run found 12 minor/patch
   updates (it should open `bot/dependencies` with auto-merge on) and majors for `@babel/core` and
   `oxfmt` (each should open a `bot/major-*` PR for review)
4. Actions → **Stack review** → **Run workflow**, to see what a monthly review produces

## Optional

- Allow the check scripts in this repo's `.claude/settings.json` so local Claude sessions don't
  ask each time: `Bash(bun run fmt)`, `Bash(bun run fmt:check)`, `Bash(bun run lint)`,
  `Bash(bun run lint:fix)`, `Bash(bun run typecheck)`, `Bash(bun run test)`,
  `Bash(bun run smoke)`, `Bash(bun run smoke:*)`, `Bash(bun run deps)`
- If you set `minimumReleaseAge` in a global `~/.bunfig.toml`, exclude your own package so a new
  release is usable straight away (Bun's `minimumReleaseAgeExcludes`). Otherwise the CLI's offer
  to switch to the latest version fails for 7 days after each release
