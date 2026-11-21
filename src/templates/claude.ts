import { json, type TemplateFiles, type TemplateOptions } from './types.ts';

export function claudeFiles(options: TemplateOptions): TemplateFiles {
  return {
    'CLAUDE.md': claudeMd(options),
    '.claude/settings.json': claudeSettings,
  };
}

const claudeSettings = json({
  $schema: 'https://json.schemastore.org/claude-code-settings.json',
  attribution: {
    commit: '',
    pr: '',
  },
  permissions: {
    allow: [
      'Bash(bun run fmt)',
      'Bash(bun run fmt:check)',
      'Bash(bun run lint)',
      'Bash(bun run lint:fix)',
      'Bash(bun run typecheck)',
      'Bash(bun run test)',
    ],
    ask: [
      'Bash(bun run deploy:*)',
      'Bash(bun run --cwd backend deploy:*)',
      'Bash(bunx wrangler deploy:*)',
      'Bash(bun run --cwd backend db:migrate:*)',
      'Bash(bunx drizzle-kit:*)',
    ],
  },
});

function claudeMd({ packageName, ui }: TemplateOptions) {
  const frontendStack =
    ui === 'shadcn'
      ? 'React 19, Vite, Tailwind CSS with shadcn/ui, React Router, TanStack Query'
      : 'React 19, Vite, Tailwind CSS, React Router, TanStack Query';

  const styling =
    ui === 'shadcn'
      ? `## Styling (frontend)

- Build UI from the shadcn/ui components in \`frontend/src/components/ui\`. Add missing ones with \`bunx shadcn add <component>\` from \`frontend/\` rather than writing them by hand
- Colors come from the theme tokens in \`frontend/src/index.css\` (\`bg-background\`, \`text-muted-foreground\`, \`border-border\`, ...). Don't hardcode hex, rgb or Tailwind palette colors in components. If a color is missing, add a token there first
`
      : `## Styling (frontend)

- Style with Tailwind utility classes. Avoid inline \`style\` objects and separate CSS files unless Tailwind can't express it
`;

  return `# ${packageName} — AI Assistant Guidelines

## Project

- Bun workspace with two packages:
    - \`frontend\`: ${frontendStack}
    - \`backend\`: Hono on Cloudflare Workers, with Drizzle ORM on Supabase Postgres through Hyperdrive
- In development, Vite on port 5173 proxies \`/api\` to the Worker on port 8787. In production, the Worker serves the built frontend as static assets
- After changing \`backend/wrangler.jsonc\`, run \`bun run --cwd backend cf-typegen\` to regenerate \`worker-configuration.d.ts\`
- Use Bun for everything: \`bun install\`, \`bun add\`, \`bun run\`, \`bunx\`. Not npm, npx, yarn or pnpm

## General

- Do not build solutions when you are finished. Do not run build or deploy commands (e.g. \`vite build\`, \`bun run build\`, \`bun run deploy\`). The check scripts below are not builds and are allowed

## Checks

- Before finishing any code change, run these from the repo root. They need no credentials, database, or network access, so run them freely:
    - \`bun run fmt\`. Formats in place; the whole repo is kept formatted
    - \`bun run lint\`. oxlint with type-aware rules, covering every workspace
    - \`bun run typecheck\`. Typechecks every workspace
    - \`bun run test\`. Runs every workspace's tests
- The project must stay fully clean: zero lint findings and zero type errors
- Fix the underlying issue rather than silencing a check. Don't disable lint rules, add \`oxlint-disable\` comments, or use \`@ts-expect-error\`/\`@ts-ignore\`/\`any\` to get a check passing. If a suppression is genuinely unavoidable, add a \`-- reason\` comment and call it out

## TypeScript

- Prefer interfaces over types unless an interface is not possible
- Avoid using ReturnType over defining standalone types for return values

## React

- Prefer export default function Component over having an export at the end of the file
- Prefer component props to be named just Props instead of ComponentNameProps for simplicity
- Use React Query for server state
- Avoid useEffect unless it is applicable and necessary
- React Compiler is enabled, so components and hooks are memoized automatically. Don't add useMemo or useCallback unless the compiler can't handle the case, such as a value passed to a non-React consumer

${styling}
## Backend

- One Hono router per resource in \`backend/src/routers/\`, mounted under \`/api\` in \`backend/src/index.ts\`
- Validate request input with \`zValidator\` from \`@hono/zod-validator\`
- Use the database through \`c.var.db\`, which \`dbMiddleware\` sets

## Database

- **NEVER run migrations or SQL scripts against the live/production database**. This includes files in \`backend/db/migrations/\` and any ad-hoc SQL executed via \`psql\`, drizzle-kit, or similar tools
- When changing \`backend/src/schema.ts\`, change the schema only. Don't create, edit, or delete files in \`backend/db/migrations/\`, and don't run drizzle-kit. The user generates and applies migrations
- Call \`.enableRLS()\` on every new table. Supabase exposes the \`public\` schema through its Data API, and RLS with no policies keeps tables private to the Worker
- If database work is needed, limit it to the local Supabase database, and only when the user has clearly requested it. When unsure which environment a connection string targets, stop and ask before running anything
`;
}
