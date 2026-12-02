// Decides what release.yml does after a push to master:
//   publish  package.json has a version that isn't on npm yet, so publish it
//   pr       src/ changed since the last release, so open a release PR that bumps the version
//   none     nothing to release
//
// Usage: bun scripts/release.ts [--write]
//   Prints the decision and writes the release notes to .bot/release.md. In GitHub Actions it also
//   sets the `action` and `version` outputs. With --write and a `pr` decision, it bumps the version
//   in package.json.
//
// The bump is a patch unless a PR in the release is labelled release:minor or release:major
import { spawnSync } from 'node:child_process';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dir, '..');
const packageJsonPath = path.join(repoRoot, 'package.json');
const notesPath = path.join(repoRoot, '.bot/release.md');
/** Changes here ship to users of the package, so they need a release */
const SHIPPED_PATHS = ['src'];

type Bump = 'major' | 'minor' | 'patch';

interface PackageJson {
  name: string;
  version: string;
  [key: string]: unknown;
}

interface PullRequest {
  number: number;
  title: string;
  labels: string[];
}

interface Change {
  title: string;
  ref: string;
  bump: Bump;
}

function run(command: string, args: string[]) {
  const result = spawnSync(command, args, { cwd: repoRoot, encoding: 'utf8' });

  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed:\n${result.stderr}`);
  }

  return result.stdout.trim();
}

function lines(output: string) {
  return output.split('\n').filter(Boolean);
}

/** Commits that changed the version in package.json, newest first */
function versionCommits() {
  return lines(run('git', ['log', '--format=%H', '-G"version":', '--', 'package.json']));
}

export function bumpVersion(version: string, bump: Bump) {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);

  if (bump === 'major') {
    return `${major + 1}.0.0`;
  }
  if (bump === 'minor') {
    return `${major}.${minor + 1}.0`;
  }
  return `${major}.${minor}.${patch + 1}`;
}

export function bumpFromLabels(labels: string[]): Bump {
  if (labels.includes('release:major')) {
    return 'major';
  }
  if (labels.includes('release:minor')) {
    return 'minor';
  }
  return 'patch';
}

export function highestBump(bumps: Bump[]): Bump {
  if (bumps.includes('major')) {
    return 'major';
  }
  if (bumps.includes('minor')) {
    return 'minor';
  }
  return 'patch';
}

/** Runs a gh api call and parses its --jq output, or returns undefined outside GitHub Actions */
function ghApi<T>(args: string[]): T | undefined {
  const repo = process.env.GITHUB_REPOSITORY;

  if (!repo) {
    return undefined;
  }

  return JSON.parse(run('gh', ['api', ...args.map((arg) => arg.replace('{repo}', repo))])) as T;
}

/** PRs merged since a commit, keyed by the commits each PR added */
function pullRequestsByCommit(since: string) {
  const mergedSince = new Date(Number(run('git', ['log', '-1', '--format=%ct', since])) * 1000)
    .toISOString()
    .replace(/\.\d+Z$/, 'Z');
  const pulls =
    ghApi<PullRequest[]>([
      '-X',
      'GET',
      'search/issues',
      '-f',
      `q=repo:{repo} is:pr is:merged merged:>=${mergedSince}`,
      '-f',
      'per_page=100',
      '--jq',
      '[.items[] | {number, title, labels: [.labels[].name]}]',
    ]) ?? [];
  const byCommit = new Map<string, PullRequest>();

  for (const pull of pulls) {
    const commits =
      ghApi<string[]>([
        `repos/{repo}/pulls/${pull.number}/commits`,
        '-f',
        'per_page=100',
        '-X',
        'GET',
        '--jq',
        '[.[].sha]',
      ]) ?? [];

    for (const sha of commits) {
      byCommit.set(sha, pull);
    }
  }

  return byCommit;
}

/**
 * The merged PRs a commit on master came from. Prefers the PR whose own commits include it, since
 * GitHub's commit-to-PR lookup attributes every commit in a merged stack to its bottom PR. Squash
 * and rebase merges put new commits on master, so those fall back to the lookup
 */
function pullRequestsFor(sha: string, byCommit: Map<string, PullRequest>): PullRequest[] {
  const pull = byCommit.get(sha);

  if (pull) {
    return [pull];
  }

  return (
    ghApi<PullRequest[]>([
      `repos/{repo}/commits/${sha}/pulls`,
      '--jq',
      '[.[] | select(.merged_at != null) | {number, title, labels: [.labels[].name]}]',
    ]) ?? []
  );
}

/** The shipped changes between two commits, one entry per PR (or per commit without a PR) */
function changesBetween(from: string, to: string): Change[] {
  const commits = lines(
    run('git', ['log', '--reverse', '--format=%H %s', `${from}..${to}`, '--', ...SHIPPED_PATHS]),
  );
  const changes = new Map<string, Change>();
  const byCommit = commits.length > 0 ? pullRequestsByCommit(from) : new Map<string, PullRequest>();

  for (const commit of commits) {
    const sha = commit.slice(0, 40);
    const subject = commit.slice(41);
    const pulls = pullRequestsFor(sha, byCommit);

    if (pulls.length === 0) {
      changes.set(sha, { title: subject, ref: sha.slice(0, 7), bump: 'patch' });
    }
    for (const pull of pulls) {
      changes.set(`#${pull.number}`, {
        title: pull.title,
        ref: `#${pull.number}`,
        bump: bumpFromLabels(pull.labels),
      });
    }
  }

  return [...changes.values()];
}

function notes(changes: Change[]) {
  return changes.map((change) => `- ${change.title} (${change.ref})`).join('\n');
}

async function isPublished(name: string, version: string) {
  const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2F')}`);

  if (response.status === 404) {
    return false;
  }
  if (!response.ok) {
    throw new Error(`Couldn't read ${name} from npm: ${response.status}`);
  }

  const packument = (await response.json()) as { versions: Record<string, unknown> };
  return version in packument.versions;
}

async function setOutputs(outputs: Record<string, string>) {
  const file = process.env.GITHUB_OUTPUT;

  if (file) {
    await appendFile(
      file,
      Object.entries(outputs)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(''),
    );
  }
}

async function main() {
  const write = process.argv.includes('--write');
  const packageJson = JSON.parse(await readFile(packageJsonPath, 'utf8')) as PackageJson;
  const [current, previous] = versionCommits();
  await mkdir(path.dirname(notesPath), { recursive: true });

  if (!current) {
    throw new Error('No commit sets the version in package.json.');
  }

  if (!(await isPublished(packageJson.name, packageJson.version))) {
    const changes = previous ? changesBetween(previous, current) : [];
    await writeFile(notesPath, `${notes(changes) || '- First release'}\n`);
    await setOutputs({ action: 'publish', version: packageJson.version });
    console.log(`Publish ${packageJson.version}`);
    return;
  }

  const changes = changesBetween(current, 'HEAD');

  if (changes.length === 0) {
    await setOutputs({ action: 'none', version: packageJson.version });
    console.log(`Nothing to release since ${packageJson.version}`);
    return;
  }

  const bump = highestBump(changes.map((change) => change.bump));
  const version = bumpVersion(packageJson.version, bump);
  const refs = changes.filter((change) => change.bump === bump).map((change) => change.ref);
  const reason =
    bump === 'patch'
      ? 'This is a patch release. Label a PR `release:minor` or `release:major` for a bigger bump.'
      : `This is a ${bump} release because ${refs.join(', ')} ${refs.length === 1 ? 'is' : 'are'} labelled \`release:${bump}\`.`;

  await writeFile(
    notesPath,
    `Releases \`${packageJson.name}@${version}\`. Merging this publishes it to npm.\n\n${reason}\n\n## Changes\n\n${notes(changes)}\n`,
  );

  if (write) {
    packageJson.version = version;
    await writeFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);
  }

  await setOutputs({ action: 'pr', version });
  console.log(`Release ${version} (${bump})\n\n${notes(changes)}`);
}

if (import.meta.main) {
  await main();
}
