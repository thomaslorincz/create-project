// Checks every pinned version against its registry and applies updates. Covers the template
// versions in src/templates/versions.json, this repo's devDependencies and Bun version, and the
// GitHub Actions used here and in the generated workflow.
//
// Usage: bun run deps [--write | --major <group>] [--report <file>] [--majors-json <file>]
//   (no flags)          report what's out of date
//   --write             apply every minor/patch update, Action update and the compatibility date
//   --major <group>     apply the major update for one group, such as react (see GROUPS)
//   --report <file>     write a Markdown summary, for a PR description
//   --majors-json <file> write the pending major updates as JSON, for a workflow matrix
//
// Only versions published at least 7 days ago are used, matching minimumReleaseAge in bunfig.toml
import { spawnSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const repoRoot = path.resolve(import.meta.dir, '..');
const versionsPath = path.join(repoRoot, 'src/templates/versions.json');
const packageJsonPath = path.join(repoRoot, 'package.json');
const workflowsDir = path.join(repoRoot, '.github/workflows');

/** Packages whose major versions move together, so they're upgraded in one PR */
const GROUPS: Record<string, string[]> = {
  babel: ['@babel/core', '@types/babel__core'],
  drizzle: ['drizzle-orm', 'drizzle-kit'],
  oxlint: ['oxlint', 'oxlint-tsgolint'],
  pg: ['pg', '@types/pg'],
  react: ['react', 'react-dom', '@types/react', '@types/react-dom'],
  tailwind: ['tailwindcss', '@tailwindcss/vite'],
  vite: ['vite', '@vitejs/plugin-react', '@rolldown/plugin-babel'],
};

interface Versions {
  npm: Record<string, string>;
  githubActions: Record<string, string>;
  cloudflareCompatibilityDate: string;
}

interface PackageJson {
  devDependencies: Record<string, string>;
  packageManager: string;
  [key: string]: unknown;
}

interface Packument {
  time: Record<string, string>;
  versions: Record<string, { deprecated?: string; dependencies?: Record<string, string> }>;
}

interface GitHubRelease {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
}

interface Update {
  name: string;
  from: string;
  to: string;
  where: string;
}

interface MajorGroup {
  group: string;
  branch: string;
  packages: Update[];
}

interface Args {
  write: boolean;
  major?: string;
  report?: string;
  majorsJson?: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { write: false };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      const value = argv[index + 1];
      if (!value) {
        throw new Error(`Expected a value after ${arg}.`);
      }
      index += 1;
      return value;
    };

    if (arg === '--write') {
      args.write = true;
    } else if (arg === '--major') {
      args.major = next();
    } else if (arg === '--report') {
      args.report = next();
    } else if (arg === '--majors-json') {
      args.majorsJson = next();
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (args.write && args.major) {
    throw new Error('Use either --write or --major, not both.');
  }

  return args;
}

export function groupOf(name: string) {
  const group = Object.entries(GROUPS).find(([, members]) => members.includes(name));
  return group ? group[0] : name.replace(/^@/, '').replace(/[^a-z0-9]+/gi, '-');
}

function parseVersion(version: string) {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map((part) => Number.parseInt(part));
  return { major, minor, patch };
}

/** Whether moving from one version to another can break, by semver's caret rules */
export function isBreaking(from: string, to: string) {
  const a = parseVersion(from);
  const b = parseVersion(to);

  if (a.major > 0) {
    return b.major !== a.major;
  }
  if (a.minor > 0) {
    return b.major > 0 || b.minor !== a.minor;
  }
  return to !== from;
}

function isOldEnough(publishedAt: string | null | undefined, now: number) {
  return (
    publishedAt !== null && publishedAt !== undefined && now - Date.parse(publishedAt) >= MIN_AGE_MS
  );
}

/** Stable versions published at least 7 days ago, highest first */
export function eligibleVersions(packument: Packument, now = Date.now()) {
  return Object.keys(packument.versions)
    .filter((version) => !version.includes('-') && !version.includes('+'))
    .filter((version) => !packument.versions[version]?.deprecated)
    .filter((version) => isOldEnough(packument.time[version], now))
    .sort((a, b) => Bun.semver.order(b, a));
}

interface Candidates {
  /** The highest version that isn't a breaking change from the current one */
  minor?: string;
  /** The highest version overall, when it's a breaking change */
  major?: string;
}

export function candidates(current: string, eligible: string[]): Candidates {
  const newer = eligible.filter((version) => Bun.semver.order(version, current) > 0);
  const minor = newer.find((version) => !isBreaking(current, version));
  const latest = newer[0];

  return { minor, major: latest && isBreaking(current, latest) ? latest : undefined };
}

async function fetchJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  const response = await fetch(url, { headers });

  if (!response.ok) {
    throw new Error(`GET ${url} failed with ${response.status}`);
  }

  return (await response.json()) as T;
}

const packuments = new Map<string, Promise<Packument>>();

function packument(name: string) {
  let pending = packuments.get(name);

  if (!pending) {
    pending = fetchJson<Packument>(`https://registry.npmjs.org/${name.replace('/', '%2F')}`);
    packuments.set(name, pending);
  }

  return pending;
}

function githubHeaders(): Record<string, string> {
  const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  return {
    Accept: 'application/vnd.github+json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** The newest major tag (`v7`) of an Action whose release is at least 7 days old */
async function latestActionMajor(name: string, now: number) {
  const releases = await fetchJson<GitHubRelease[]>(
    `https://api.github.com/repos/${name}/releases?per_page=30`,
    githubHeaders(),
  );
  const majors = releases
    .filter((release) => !release.draft && !release.prerelease)
    .filter((release) => isOldEnough(release.published_at, now))
    .map((release) => /^v(\d+)(?:\.\d+){0,2}$/.exec(release.tag_name)?.[1])
    .filter((major) => major !== undefined)
    .map(Number);

  if (majors.length === 0) {
    return undefined;
  }

  const tag = `v${Math.max(...majors)}`;
  // Workflows pin the moving major tag, so only offer it if the Action publishes one
  const response = await fetch(`https://api.github.com/repos/${name}/git/ref/tags/${tag}`, {
    headers: githubHeaders(),
  });

  return response.ok ? tag : undefined;
}

function majorOf(tag: string) {
  return Number.parseInt(tag.replace(/^v/, ''));
}

/** workerd versions encode their release date (1.20261110.1), the newest compatibility date it supports */
async function compatibilityDateFor(wranglerVersion: string) {
  const wrangler = (await packument('wrangler')).versions[wranglerVersion];
  const workerd = wrangler?.dependencies?.workerd;
  const match = workerd ? /^1\.(\d{4})(\d{2})(\d{2})\./.exec(workerd) : null;

  return match ? `${match[1]}-${match[2]}-${match[3]}` : undefined;
}

async function workflowFiles() {
  try {
    const entries = await readdir(workflowsDir);
    return entries
      .filter((entry) => /\.ya?ml$/.test(entry))
      .map((entry) => path.join(workflowsDir, entry));
  } catch {
    return [];
  }
}

const usesPattern = /(uses:\s*)([\w.-]+\/[\w.-]+)@(v\d+)\b/g;

function markdownTable(updates: Update[]) {
  const rows = updates.map(
    ({ name, from, to, where }) => `| \`${name}\` | ${from} | ${to} | ${where} |`,
  );
  return ['| Package | From | To | Where |', '| --- | --- | --- | --- |', ...rows].join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const now = Date.now();
  const versions = JSON.parse(await readFile(versionsPath, 'utf8')) as Versions;
  const packageJson = JSON.parse(await readFile(packageJsonPath, 'utf8')) as PackageJson;
  const bunVersion = packageJson.packageManager.replace(/^bun@/, '');

  // Every npm package pinned anywhere, with where it's pinned. Bun's releases are on npm too
  const pinned = new Map<string, { version: string; where: string[] }>();
  const addPin = (name: string, version: string, where: string) => {
    const existing = pinned.get(name);
    if (existing) {
      existing.where.push(where);
    } else {
      pinned.set(name, { version, where: [where] });
    }
  };
  for (const [name, version] of Object.entries(versions.npm)) {
    addPin(name, version, 'templates');
  }
  for (const [name, version] of Object.entries(packageJson.devDependencies)) {
    addPin(name, version, 'this repo');
  }
  addPin('bun', bunVersion, 'this repo (packageManager)');

  const minorUpdates: Update[] = [];
  const majorUpdates: Update[] = [];

  await Promise.all(
    [...pinned].map(async ([name, { version, where }]) => {
      const found = candidates(version, eligibleVersions(await packument(name), now));
      const label = where.join(', ');

      if (found.minor) {
        minorUpdates.push({ name, from: version, to: found.minor, where: label });
      }
      if (found.major) {
        majorUpdates.push({ name, from: version, to: found.major, where: label });
      }
    }),
  );

  // Actions pinned in the generated workflow and in this repo's workflows
  const actionPins = new Map<string, { version: string; where: string[] }>();
  for (const [name, version] of Object.entries(versions.githubActions)) {
    actionPins.set(name, { version, where: ['templates'] });
  }
  const workflows = await workflowFiles();
  for (const file of workflows) {
    for (const match of (await readFile(file, 'utf8')).matchAll(usesPattern)) {
      const [, , name, version] = match;
      if (!name || !version) {
        continue;
      }
      const existing = actionPins.get(name);
      const where = `.github/workflows/${path.basename(file)}`;
      if (!existing) {
        actionPins.set(name, { version, where: [where] });
      } else if (!existing.where.includes(where)) {
        existing.where.push(where);
        // Report the oldest pin, so a lagging workflow still gets updated
        if (majorOf(version) < majorOf(existing.version)) {
          existing.version = version;
        }
      }
    }
  }

  const actionUpdates: Update[] = [];
  await Promise.all(
    [...actionPins].map(async ([name, { version, where }]) => {
      const latest = await latestActionMajor(name, now);
      if (latest && majorOf(latest) > majorOf(version)) {
        actionUpdates.push({ name, from: version, to: latest, where: where.join(', ') });
      }
    }),
  );

  const byName = (a: Update, b: Update) => a.name.localeCompare(b.name);
  minorUpdates.sort(byName);
  majorUpdates.sort(byName);
  actionUpdates.sort(byName);

  const majorGroups = new Map<string, MajorGroup>();
  for (const update of majorUpdates) {
    const group = groupOf(update.name);
    const entry = majorGroups.get(group) ?? { group, branch: `bot/major-${group}`, packages: [] };
    entry.packages.push(update);
    majorGroups.set(group, entry);
  }

  // Decide what to apply
  let applied: Update[] = [];
  if (args.write) {
    applied = [...minorUpdates, ...actionUpdates];
  } else if (args.major) {
    const group = majorGroups.get(args.major);
    if (!group) {
      throw new Error(`No major update is waiting for "${args.major}".`);
    }
    const members = new Set(GROUPS[args.major] ?? group.packages.map((update) => update.name));
    // Take every member to its newest version, breaking or not, so the group stays in step
    applied = [
      ...group.packages,
      ...minorUpdates.filter(
        (update) => members.has(update.name) && !group.packages.some((p) => p.name === update.name),
      ),
    ];
  }

  const npmApplied = applied.filter((update) => pinned.has(update.name));
  const actionsApplied = applied.filter((update) => actionPins.has(update.name));

  for (const { name, to } of npmApplied) {
    if (name in versions.npm) {
      versions.npm[name] = to;
    }
    if (name in packageJson.devDependencies) {
      packageJson.devDependencies[name] = to;
    }
    if (name === 'bun') {
      packageJson.packageManager = `bun@${to}`;
    }
  }

  for (const { name, to } of actionsApplied) {
    if (name in versions.githubActions) {
      versions.githubActions[name] = to;
    }
  }

  // The compatibility date follows the workerd release that the pinned wrangler ships with
  let compatibilityUpdate: Update | undefined;
  if (args.write || args.major) {
    const date = await compatibilityDateFor(versions.npm.wrangler ?? '');
    if (date && date > versions.cloudflareCompatibilityDate) {
      compatibilityUpdate = {
        name: 'compatibility_date',
        from: versions.cloudflareCompatibilityDate,
        to: date,
        where: 'templates (wrangler.jsonc)',
      };
      versions.cloudflareCompatibilityDate = date;
    }
  }

  const changed = applied.length > 0 || compatibilityUpdate !== undefined;

  if (changed) {
    await writeFile(versionsPath, `${JSON.stringify(versions, null, 2)}\n`);
    await writeFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);

    for (const file of workflows) {
      const contents = await readFile(file, 'utf8');
      const updated = contents.replace(usesPattern, (match, prefix: string, name: string) => {
        const update = actionsApplied.find((candidate) => candidate.name === name);
        return update ? `${prefix}${name}@${update.to}` : match;
      });
      if (updated !== contents) {
        await writeFile(file, updated);
      }
    }

    if (npmApplied.some((update) => update.where.includes('this repo'))) {
      run('bun', ['install']);
    }
    run('bun', ['run', 'fmt']);
  }

  // Report
  const pendingMajors = [...majorGroups.values()].filter((group) => group.group !== args.major);
  const sections: string[] = [];
  const appliedAll = [...applied, ...(compatibilityUpdate ? [compatibilityUpdate] : [])];

  if (args.write || args.major) {
    sections.push(
      appliedAll.length > 0
        ? `## Updated\n\n${markdownTable(appliedAll)}`
        : '## Updated\n\nEverything is up to date.',
    );
  } else {
    const available = [...minorUpdates, ...actionUpdates];
    sections.push(
      available.length > 0
        ? `## Minor and patch updates (\`bun run deps --write\`)\n\n${markdownTable(available)}`
        : '## Minor and patch updates\n\nNone.',
    );
  }

  if (pendingMajors.length > 0) {
    const list = pendingMajors
      .map(
        (group) =>
          `- **${group.group}** (\`bun run deps --major ${group.group}\`): ${group.packages
            .map((update) => `\`${update.name}\` ${update.from} → ${update.to}`)
            .join(', ')}`,
      )
      .join('\n');
    sections.push(`## Major updates waiting\n\n${list}`);
  }

  const report = `${sections.join('\n\n')}\n`;
  console.log(`\n${report}`);

  if (args.report) {
    await writeFile(args.report, report);
  }
  if (args.majorsJson) {
    await writeFile(args.majorsJson, JSON.stringify(pendingMajors));
  }
}

function run(command: string, commandArgs: string[]) {
  console.log(`> ${[command, ...commandArgs].join(' ')}`);
  const result = spawnSync(command, commandArgs, { cwd: repoRoot, stdio: 'inherit' });

  if (result.status !== 0) {
    throw new Error(`${command} ${commandArgs.join(' ')} failed`);
  }
}

if (import.meta.main) {
  await main();
}
