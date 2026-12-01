## React

- Prefer export default function Component over having an export at the end of the file
- Prefer component props to be named just Props instead of ComponentNameProps for simplicity
- Use React Query for server state
- Avoid useEffect unless it is applicable and necessary
- React Compiler is enabled, so components and hooks are memoized automatically. Don't add useMemo or useCallback unless the compiler can't handle the case, such as a value passed to a non-React consumer

{{styling}}

## Backend

- One Hono router per resource in `backend/src/routers/`, mounted under `/api` in `backend/src/index.ts`
- Validate request input with `zValidator` from `@hono/zod-validator`
- Use the database through `c.var.db`, which `dbMiddleware` sets

## Database

- **NEVER run migrations or SQL scripts against the live/production database**. This includes files in `backend/db/migrations/` and any ad-hoc SQL executed via `psql`, drizzle-kit, or similar tools
- When changing `backend/src/schema.ts`, change the schema only. Don't create, edit, or delete files in `backend/db/migrations/`, and don't run drizzle-kit. The user generates and applies migrations
- Call `.enableRLS()` on every new table. Supabase exposes the `public` schema through its Data API, and RLS with no policies keeps tables private to the Worker
- If database work is needed, limit it to the local Supabase database, and only when the user has clearly requested it. When unsure which environment a connection string targets, stop and ask before running anything
