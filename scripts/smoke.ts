// Scaffolds every variant (each web UI choice, and minimal) into a temp directory and runs its
// checks and tests. Web projects are also built, deploy-dry-run, and started so the running Worker
// can be checked.
// Usage: bun run smoke [--variant tailwind|shadcn|minimal] [--keep]
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { UI_CHOICES } from '../src/templates/types.ts';

/** Each web UI choice, plus the minimal kind */
const VARIANTS = [...UI_CHOICES, 'minimal'] as const;
type Variant = (typeof VARIANTS)[number];

const args = process.argv.slice(2);
const keep = args.includes('--keep');
const variantIndex = args.indexOf('--variant');
const requested = variantIndex === -1 ? undefined : args[variantIndex + 1];

if (requested !== undefined && !VARIANTS.some((variant) => variant === requested)) {
  throw new Error(`Unknown variant "${requested}". Use: ${VARIANTS.join(', ')}.`);
}

const variants: readonly Variant[] = requested ? [requested as Variant] : VARIANTS;

const repoRoot = path.resolve(import.meta.dir, '..');

// The scaffolds below should use this checkout, not offer to switch to the published version
process.env.CREATE_PROJECT_SKIP_UPDATE_CHECK = '1';

function run(command: string, commandArgs: string[], cwd: string) {
  console.log(`\n[smoke] ${path.basename(cwd)}$ ${[command, ...commandArgs].join(' ')}`);
  const result = spawnSync(command, commandArgs, { cwd, stdio: 'inherit' });

  if (result.status !== 0) {
    throw new Error(`${command} ${commandArgs.join(' ')} failed in ${cwd}`);
  }
}

function check(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Running Worker: ${message}`);
  }
}

async function freePort() {
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = server;
  await server.stop();
  return port;
}

/** Waits for the Worker to answer, since wrangler dev takes a few seconds to start */
async function waitForWorker(url: string, worker: Bun.Subprocess) {
  const deadline = Date.now() + 60_000;

  while (Date.now() < deadline) {
    if (worker.exitCode !== null) {
      throw new Error(`wrangler dev exited with code ${worker.exitCode}`);
    }
    try {
      return await fetch(url);
    } catch {
      await Bun.sleep(500);
    }
  }

  throw new Error(`wrangler dev didn't answer ${url} within 60s`);
}

/**
 * Starts the built project with wrangler dev, as \`bun run dev\` does, and checks the API, the
 * frontend assets and SPA routing. Routes that need the database aren't covered
 */
async function checkRunningWorker(backendDir: string) {
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  console.log(`\n[smoke] ${path.basename(path.dirname(backendDir))}$ wrangler dev on ${origin}`);

  const worker = Bun.spawn(['bunx', 'wrangler', 'dev', '--ip', '127.0.0.1', '--port', `${port}`], {
    cwd: backendDir,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
    stdout: 'inherit',
    stderr: 'inherit',
  });

  try {
    const health = await waitForWorker(`${origin}/api/health`, worker);
    check(health.status === 200, `GET /api/health returned ${health.status}`);
    const body = (await health.json()) as { ok?: boolean; env?: string };
    check(body.ok === true, 'GET /api/health did not report ok');
    check(body.env === 'development', `ENV is ${body.env}, so .dev.vars wasn't loaded`);

    const missing = await fetch(`${origin}/api/does-not-exist`);
    check(missing.status === 404, `GET /api/does-not-exist returned ${missing.status}`);
    check(
      (missing.headers.get('content-type') ?? '').includes('application/json'),
      'unknown /api routes should reach the Worker, not the SPA fallback',
    );

    for (const route of ['/', '/some/client/route']) {
      // Sent like a browser navigation, which is what the SPA fallback answers
      const page = await fetch(`${origin}${route}`, {
        headers: { Accept: 'text/html', 'Sec-Fetch-Mode': 'navigate' },
      });
      const html = await page.text();
      check(page.status === 200, `GET ${route} returned ${page.status}`);
      check(html.includes('<div id="root"></div>'), `GET ${route} didn't serve index.html`);

      if (route === '/') {
        const script = /<script[^>]+src="([^"]+\.js)"/.exec(html)?.[1];
        check(script !== undefined, 'index.html has no script');
        const asset = await fetch(`${origin}${script}`);
        check(asset.status === 200, `GET ${script} returned ${asset.status}`);
      }
    }

    console.log('[smoke] Worker answered the API, assets and SPA routes');
  } finally {
    worker.kill('SIGTERM');
    const exited = await Promise.race([worker.exited, Bun.sleep(10_000).then(() => false)]);
    if (exited === false) {
      worker.kill('SIGKILL');
    }
  }
}

for (const variant of variants) {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), `create-project-smoke-${variant}-`));
  const projectDir = path.join(tempDir, 'smoke-app');
  const options =
    variant === 'minimal' ? ['--kind', 'minimal'] : ['--kind', 'web', '--ui', variant];

  try {
    run('bun', [path.join(repoRoot, 'src/index.ts'), 'smoke-app', ...options], tempDir);
    run('bun', ['run', 'fmt:check'], projectDir);
    run('bun', ['run', 'lint'], projectDir);
    run('bun', ['run', 'typecheck'], projectDir);
    run('bun', ['run', 'test'], projectDir);

    if (variant === 'minimal') {
      run('bun', ['run', 'start'], projectDir);
      console.log(`\n[smoke] ${variant}: passed`);
      continue;
    }

    run('bun', ['run', 'build'], projectDir);
    run(
      'bunx',
      ['wrangler', 'deploy', '--dry-run', '--outdir', path.join(tempDir, 'worker')],
      path.join(projectDir, 'backend'),
    );
    await checkRunningWorker(path.join(projectDir, 'backend'));
    console.log(`\n[smoke] ${variant}: passed`);
  } finally {
    if (keep) {
      console.log(`[smoke] kept ${projectDir}`);
    } else {
      await rm(tempDir, { force: true, recursive: true });
    }
  }
}
