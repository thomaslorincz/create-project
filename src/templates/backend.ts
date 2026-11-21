import { json, type TemplateFiles, type TemplateOptions } from './types.ts';

/** The database that `supabase start` runs locally */
const LOCAL_DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

export function backendFiles(options: TemplateOptions): TemplateFiles {
  return {
    'backend/package.json': backendPackageJson(options),
    'backend/wrangler.jsonc': wranglerJsonc(options),
    'backend/tsconfig.json': tsconfig,
    'backend/drizzle.config.ts': drizzleConfig,
    'backend/.dev.vars': devVars,
    'backend/.env': dotEnv,
    'backend/db/migrations/.gitkeep': '',
    'backend/src/index.ts': indexTs,
    'backend/src/db.ts': dbTs,
    'backend/src/schema.ts': schemaTs,
    'backend/src/types.ts': typesTs,
    'backend/src/routers/health.ts': healthRouterTs,
    'backend/src/routers/health.test.ts': healthTestTs,
    'backend/src/routers/projects.ts': projectsRouterTs,
  };
}

function backendPackageJson({ packageName }: TemplateOptions) {
  return json({
    name: `${packageName}-backend`,
    version: '0.0.0',
    private: true,
    type: 'module',
    scripts: {
      dev: 'wrangler dev',
      deploy: 'wrangler deploy',
      typecheck: 'tsc --noEmit',
      test: 'vitest run',
      'cf-typegen': 'wrangler types',
      'db:generate': 'drizzle-kit generate',
      'db:migrate': 'drizzle-kit migrate',
    },
    dependencies: {
      '@hono/zod-validator': '0.9.1',
      'drizzle-orm': '0.45.4',
      hono: '4.13.18',
      pg: '8.23.1',
      zod: '4.6.7',
    },
    devDependencies: {
      '@types/node': '26.6.6',
      '@types/pg': '8.23.1',
      'drizzle-kit': '0.31.11',
      typescript: '7.0.2',
      vitest: '5.1.0',
      wrangler: '4.161.0',
    },
  });
}

function wranglerJsonc({ workerName }: TemplateOptions) {
  return `{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "${workerName}",
  "main": "src/index.ts",
  "compatibility_date": "2026-11-01",
  "compatibility_flags": ["nodejs_compat"],
  "observability": {
    "enabled": true,
    "traces": {
      "enabled": true
    }
  },
  "placement": {
    "region": "aws:ca-central-1"
  },
  "assets": {
    "directory": "../frontend/dist",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    // Requests for /api/* always reach the Worker, even when no asset matches
    "run_worker_first": ["/api/*"]
  },
  // Pools connections to Supabase's direct connection. Before deploying, create a config with
  // \`wrangler hyperdrive create\` and put its id here (see README.md)
  "hyperdrive": [
    {
      "binding": "HYPERDRIVE",
      "id": "00000000000000000000000000000000",
      "localConnectionString": "${LOCAL_DATABASE_URL}"
    }
  ],
  "vars": {
    "ENV": "production"
  }
}
`;
}

const tsconfig = json({
  compilerOptions: {
    target: 'es2023',
    lib: ['es2023'],
    module: 'esnext',
    moduleResolution: 'bundler',
    resolveJsonModule: true,
    noEmit: true,
    isolatedModules: true,
    verbatimModuleSyntax: true,
    erasableSyntaxOnly: true,
    forceConsistentCasingInFileNames: true,
    strict: true,
    noUnusedLocals: true,
    noUnusedParameters: true,
    noFallthroughCasesInSwitch: true,
    skipLibCheck: true,
    types: ['./worker-configuration.d.ts', 'node'],
    paths: {
      '@/*': ['./src/*'],
    },
  },
  include: ['worker-configuration.d.ts', 'src/**/*.ts', 'drizzle.config.ts'],
});

const drizzleConfig = `import { type Config, defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/schema.ts',
  out: './db/migrations',
  dialect: 'postgresql',
  dbCredentials: {
    // Read from backend/.env, which Bun loads for package.json scripts
    url: process.env.DATABASE_URL as string,
  },
}) satisfies Config;
`;

const devVars = `ENV=development
`;

const dotEnv = `# Used by Drizzle Kit (db:generate, db:migrate). Points at the local Supabase database
DATABASE_URL=${LOCAL_DATABASE_URL}
`;

const schemaTs = `import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Supabase exposes the public schema through its Data API. Enabling RLS with no policies keeps
// tables private to the Worker, which connects as the database owner and bypasses RLS
export const projects = pgTable('projects', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}).enableRLS();
`;

const typesTs = `import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type * as schema from './schema';

export type DB = NodePgDatabase<typeof schema>;

interface AppVariables {
  db: DB;
}

export interface AppContext {
  Bindings: Env;
  Variables: AppVariables;
}
`;

const dbTs = `import { drizzle } from 'drizzle-orm/node-postgres';
import { createMiddleware } from 'hono/factory';
import { Pool } from 'pg';
import * as schema from './schema';
import type { AppContext, DB } from './types';

export function initDb(env: Env): DB {
  // Hyperdrive sits in front of the database, with node-postgres, Cloudflare's preferred driver for it
  const pool = new Pool({
    connectionString: env.HYPERDRIVE.connectionString,
    // Hyperdrive does the pooling. This only caps one request's connections, under Workers' limit of 6
    max: 5,
    // pg waits forever by default, so a stall would hang the request instead of erroring
    connectionTimeoutMillis: 10_000,
    query_timeout: 20_000,
  });
  // An idle connection that errors would otherwise throw as an unhandled 'error' event. The pool
  // discards it and the next query reconnects
  pool.on('error', (error) => console.warn('Idle database connection closed:', error));

  return drizzle(pool, { schema });
}

export const dbMiddleware = createMiddleware<AppContext>(async (c, next) => {
  c.set('db', initDb(c.env));
  await next();
});
`;

const healthRouterTs = `import { Hono } from 'hono';
import type { AppContext } from '../types';

const healthRouter = new Hono<AppContext>();

healthRouter.get('/', (c) => {
  return c.json({
    ok: true,
    message: 'API is healthy',
    env: c.env.ENV,
  });
});

export default healthRouter;
`;

const healthTestTs = `import { describe, expect, it } from 'vitest';
import app from '../index';

describe('GET /api/health', () => {
  it('reports that the API is healthy', async () => {
    const env = { ENV: 'test' } as Partial<Env>;
    const response = await app.request('/api/health', {}, env);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, message: 'API is healthy', env: 'test' });
  });
});
`;

const projectsRouterTs = `import { zValidator } from '@hono/zod-validator';
import { desc } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { dbMiddleware } from '../db';
import { projects } from '../schema';
import type { AppContext } from '../types';

const projectsRouter = new Hono<AppContext>();

projectsRouter.use(dbMiddleware);

projectsRouter.get('/', async (c) => {
  const rows = await c.var.db.select().from(projects).orderBy(desc(projects.createdAt));
  return c.json(rows);
});

projectsRouter.post('/', zValidator('json', z.object({ name: z.string().trim().min(1) })), async (c) => {
  const { name } = c.req.valid('json');
  const [project] = await c.var.db.insert(projects).values({ name }).returning();
  return c.json(project, 201);
});

export default projectsRouter;
`;

const indexTs = `import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { ZodError } from 'zod';
import healthRouter from './routers/health';
import projectsRouter from './routers/projects';
import type { AppContext } from './types';

const app = new Hono<AppContext>();

app.route('/api/health', healthRouter);
app.route('/api/projects', projectsRouter);

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return err.getResponse();
  }
  if (err instanceof ZodError) {
    return c.json({ error: 'Invalid request', issues: err.issues }, 400);
  }

  console.error(\`Error in \${c.req.method} \${c.req.path}:\`, err);
  return c.json({ error: 'Failed to process request' }, 500);
});

app.notFound((c) => c.json({ error: 'Not found' }, 404));

export default app;
`;
