// Scaffolds a project for each UI choice into a temp directory and runs its checks, build and a
// deploy dry run. Usage: bun run smoke [--ui tailwind|shadcn] [--keep]
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { UI_CHOICES, type UiChoice } from '../src/templates/types.ts';

const args = process.argv.slice(2);
const keep = args.includes('--keep');
const uiIndex = args.indexOf('--ui');
const uis: readonly UiChoice[] = uiIndex === -1 ? UI_CHOICES : [args[uiIndex + 1] as UiChoice];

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

for (const ui of uis) {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), `create-project-smoke-${ui}-`));
  const projectDir = path.join(tempDir, 'smoke-app');

  try {
    run('bun', [path.join(repoRoot, 'src/index.ts'), 'smoke-app', '--ui', ui], tempDir);
    run('bun', ['run', 'fmt:check'], projectDir);
    run('bun', ['run', 'lint'], projectDir);
    run('bun', ['run', 'typecheck'], projectDir);
    run('bun', ['run', 'test'], projectDir);
    run('bun', ['run', 'build'], projectDir);
    run(
      'bunx',
      ['wrangler', 'deploy', '--dry-run', '--outdir', path.join(tempDir, 'worker')],
      path.join(projectDir, 'backend'),
    );
    console.log(`\n[smoke] ${ui}: passed`);
  } finally {
    if (keep) {
      console.log(`[smoke] kept ${projectDir}`);
    } else {
      await rm(tempDir, { force: true, recursive: true });
    }
  }
}
