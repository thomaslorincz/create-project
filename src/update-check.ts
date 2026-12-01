import { spawn } from 'node:child_process';
import { stdin as input, stdout as output } from 'node:process';
import readline from 'node:readline/promises';
import packageJson from '../package.json';

/** Set by the re-run below, and by the smoke test, to skip the check */
const SKIP_ENV = 'CREATE_PROJECT_SKIP_UPDATE_CHECK';
const TIMEOUT_MS = 2000;

/** The latest published version, or undefined when npm can't be reached quickly */
export async function latestVersion(name = packageJson.name): Promise<string | undefined> {
  try {
    const response = await fetch(
      `https://registry.npmjs.org/-/package/${name.replace('/', '%2F')}/dist-tags`,
      { signal: AbortSignal.timeout(TIMEOUT_MS) },
    );

    if (!response.ok) {
      return undefined;
    }

    const tags = (await response.json()) as { latest?: string };
    return tags.latest;
  } catch {
    return undefined;
  }
}

export function isOutdated(current: string, latest: string | undefined): latest is string {
  return latest !== undefined && Bun.semver.order(current, latest) < 0;
}

/**
 * Warns when a newer version is published, since bunx can keep running a cached copy. In a
 * terminal, offers to re-run the command with the latest version. Returns its exit code when it
 * did, or undefined to carry on with this version
 */
export async function checkForUpdate(argv: string[]): Promise<number | undefined> {
  if (process.env[SKIP_ENV]) {
    return undefined;
  }

  const current = packageJson.version;
  const latest = await latestVersion();

  if (!isOutdated(current, latest)) {
    return undefined;
  }

  const command = `bunx ${packageJson.name}@${latest}`;
  console.log(`\ncreate-project ${latest} is available. This is ${current}.`);

  if (!input.isTTY) {
    console.log(`Run ${command} to use it.\n`);
    return undefined;
  }

  const rl = readline.createInterface({ input, output });
  let answer: string;

  try {
    answer = await rl.question(`Use ${latest} instead? (Y/n) `);
  } finally {
    rl.close();
  }

  if (/^n/i.test(answer.trim())) {
    return undefined;
  }

  return await new Promise<number>((resolve, reject) => {
    const child = spawn('bunx', [`${packageJson.name}@${latest}`, ...argv], {
      stdio: 'inherit',
      env: { ...process.env, [SKIP_ENV]: '1' },
      shell: process.platform === 'win32',
    });

    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}
