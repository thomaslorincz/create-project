# create-project — AI Assistant Guidelines

## Project

- A Bun CLI that scaffolds a full stack project. The CLI is in `src/scaffold.ts`; everything it generates is in `src/templates/*.ts`, as functions returning a map of relative path → file contents
- Template files are TypeScript template strings. Escape `` ` `` and `${` inside them, and keep the generated code formatted the way the generated project's oxfmt config formats it (the smoke test checks this)
- The generated project has its own conventions in the `CLAUDE.md` that `src/templates/claude.ts` writes. Generated code should follow them
- Use Bun for everything: `bun install`, `bun add`, `bun run`, `bunx`. Not npm, npx, yarn or pnpm

## Checks

- Before finishing any change, run from the repo root:
  - `bun run fmt`
  - `bun run lint`
  - `bun run typecheck`
- After changing anything in `src/templates/` or how the CLI scaffolds, also run `bun run smoke`. It scaffolds every UI variant into a temp directory and runs the generated project's checks, tests, build and a deploy dry run. It needs network access to install packages
- Fix the underlying issue rather than silencing a check. Don't disable lint rules, add `oxlint-disable` comments, or use `@ts-expect-error`/`@ts-ignore`/`any` to get a check passing

## Dependencies

- Pin exact versions in the templates, published at least 7 days ago. The generated `bunfig.toml` sets `minimumReleaseAge`, which rejects newer versions
- When bumping a major version, check the generated code still matches the library's current API, not only that the smoke test passes

## TypeScript

- Prefer interfaces over types unless an interface is not possible
- Avoid using ReturnType over defining standalone types for return values
