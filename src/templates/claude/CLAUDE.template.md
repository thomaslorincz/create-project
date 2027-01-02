# {{projectName}} — AI Assistant Guidelines

## Project

{{project}}
- Use Bun for everything: `bun install`, `bun add`, `bun run`, `bunx`. Not npm, npx, yarn or pnpm

## General

- **Never merge a pull request**, and don't offer to. Push, update the description, report CI, then stop. The user reviews and merges. Approval covers only what existed when it was given, so work added afterwards needs a new look
- Never commit directly to the default branch. Check the current branch before the first edit, since the user may have switched it, and commit each step on a feature branch once its checks pass
- Do not build solutions when you are finished. Do not run build, deploy or publish commands (e.g. `bun run build`, `bun run deploy`). The check scripts below are not builds and are allowed. A build is fine when its output is the thing being checked, such as bundle size, if it goes to a temporary folder
- Say how each claim was checked: read, typechecked, tested or run. Never call a refactor "safe" without tests or a run behind it
- Never print values from `.env` files. Read only the names you need
- When something you learn here would help every new project, not just this one (a rule that had to be repeated, a settings change, a fix to a generated config file), suggest that the user run `/upstream` to propose it to the template this project came from

## Checks

- Before finishing any code change, run these from the repo root. They need no credentials, database, or network access, so run them freely:
  - `bun run fmt`. Formats in place; the whole repo is kept formatted
  - `bun run lint`. oxlint with type-aware rules, across the whole repo
  - `bun run typecheck`. Typechecks everything
  - `bun run test`. Runs all the tests
- The project must stay fully clean: zero lint findings and zero type errors
- Fix the underlying issue rather than silencing a check. Don't disable lint rules, add `oxlint-disable` comments, or use `@ts-expect-error`/`@ts-ignore`/`any` to get a check passing. If a suppression is genuinely unavoidable, add a `-- reason` comment and call it out

## TypeScript

- Prefer interfaces over types unless an interface is not possible
- Avoid using ReturnType over defining standalone types for return values

{{stack}}
