# create-project — AI Assistant Guidelines

## Project

- A Bun CLI that scaffolds a full stack project. The CLI is in `src/scaffold.ts`; everything it generates is in `src/templates/*.ts`, as functions returning a map of relative path → file contents
- Template files are TypeScript template strings. Escape `` ` `` and `${` inside them, and keep the generated code formatted the way the generated project's oxfmt config formats it (the smoke test checks this)
- There are two kinds of project: `web` (the full stack workspace, with a `--ui` choice) and `minimal` (Bun + TypeScript, for anything that isn't a web app; `src/templates/minimal.ts`). `src/templates/root.ts` and the Claude setup are shared by both, so keep shared files free of web-only content
- `src/templates/claude/` holds the master Claude Code rules and settings that every new project gets, as plain files. `CLAUDE.template.md` is the generated project's `CLAUDE.md`, with `{{placeholders}}` that `src/templates/claude.ts` fills in: `project-<kind>.md` becomes the Project section's description, `stack-web.md` adds the React, Backend and Database sections to web projects, and `styling-<ui>.md` becomes its Styling section. Rules that apply to every project go in `CLAUDE.template.md` itself. It isn't named `CLAUDE.md` so Claude Code doesn't load it as rules for this repo
- Everything in `src/templates/claude/skills/` is copied to the generated project's `.claude/skills/`. That includes `/upstream`, which generated projects use to propose a learning back to this repo as a PR, so expect PRs that edit the master rules from it
- Generated code should follow the conventions in `CLAUDE.template.md`
- Use Bun for everything: `bun install`, `bun add`, `bun run`, `bunx`. Not npm, npx, yarn or pnpm

## Checks

- Before finishing any change, run from the repo root:
  - `bun run fmt`
  - `bun run lint`
  - `bun run typecheck`
  - `bun run test` (unit tests, `*.test.ts` next to the code. They're left out of the published package)
- After changing anything in `src/templates/` or how the CLI scaffolds, also run `bun run smoke`. It scaffolds every variant (`--variant tailwind|shadcn|minimal` for one) into a temp directory and runs the generated project's checks, tests, build and a deploy dry run, then starts the Worker with `wrangler dev` and checks the API, assets and SPA routing respond. It needs network access to install packages
- CI (`.github/workflows/ci.yml`) runs the same checks and the smoke test on every PR. Its `Checks` job is the required status check on `master`
- Fix the underlying issue rather than silencing a check. Don't disable lint rules, add `oxlint-disable` comments, or use `@ts-expect-error`/`@ts-ignore`/`any` to get a check passing

## Dependencies

- Pin exact versions in the templates, published at least 7 days ago. The generated `bunfig.toml` sets `minimumReleaseAge`, which rejects newer versions
- Every version the templates use lives in `src/templates/versions.json` (npm packages, GitHub Actions and the Workers compatibility date). Templates read it through `src/templates/versions.ts` (`pin()`, `npmVersion()`, `action()`), so never write a version into a template directly. A new package goes into `versions.json` first
- `bun run deps` reports what's out of date. `bun run deps --write` applies minor/patch updates everywhere, including this repo's devDependencies, Bun version and workflow Actions. `bun run deps --major <group>` applies one major update. The weekly `dependencies.yml` workflow runs these and opens the PRs
- When bumping a major version, check the generated code still matches the library's current API, not only that the smoke test passes

## TypeScript

- Prefer interfaces over types unless an interface is not possible
- Avoid using ReturnType over defining standalone types for return values

## Releases

- Don't bump the version in `package.json` by hand. After a merge to `master` that changes `src/`, `release.yml` opens a `bot/release` PR with the next version and release notes, which auto-merges once CI passes and then publishes to npm (`scripts/release.ts` decides what to do)
- Releases are patches by default. Label a PR `release:minor` for new features or changes in what gets generated, and `release:major` for breaking changes to the CLI's options
