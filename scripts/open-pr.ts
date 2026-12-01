// Commits the working tree to a bot branch and opens or updates its PR. Used by the workflows, so
// every bot PR is made the same way. Needs `gh` authenticated with a token whose pushes trigger CI
// (BOT_TOKEN), since pushes made with the workflow's own GITHUB_TOKEN don't start other workflows.
//
// Usage: bun scripts/open-pr.ts --branch <name> --title <title> --body-file <file>
//          [--label <name>]... [--auto-merge] [--base master]
//
// With --auto-merge, auto-merge is only turned on when master requires status checks, so a bot PR
// can never merge before CI has passed
import { spawnSync } from 'node:child_process';

interface Args {
  branch: string;
  title: string;
  bodyFile: string;
  labels: string[];
  autoMerge: boolean;
  base: string;
}

/** Labels the bots use, created on first use */
const LABELS: Record<string, { color: string; description: string }> = {
  dependencies: { color: '0366d6', description: 'Dependency updates' },
  'release:minor': { color: 'fbca04', description: 'Release this change as a minor version' },
  'release:major': { color: 'd93f0b', description: 'Release this change as a major version' },
  release: { color: '0e8a16', description: 'Release PR opened by release.yml' },
  'needs-review': { color: 'b60205', description: 'A bot changed code; review before merging' },
};

function parseArgs(argv: string[]): Args {
  const args: Partial<Args> & { labels: string[] } = {
    labels: [],
    autoMerge: false,
    base: 'master',
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = argv[index + 1];

    if (arg === '--auto-merge') {
      args.autoMerge = true;
      continue;
    }
    if (!value) {
      throw new Error(`Expected a value after ${arg}.`);
    }
    index += 1;

    if (arg === '--branch') {
      args.branch = value;
    } else if (arg === '--title') {
      args.title = value;
    } else if (arg === '--body-file') {
      args.bodyFile = value;
    } else if (arg === '--label') {
      args.labels.push(value);
    } else if (arg === '--base') {
      args.base = value;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!args.branch || !args.title || !args.bodyFile) {
    throw new Error('--branch, --title and --body-file are required.');
  }

  return args as Args;
}

function run(command: string, commandArgs: string[], options: { allowFailure?: boolean } = {}) {
  const result = spawnSync(command, commandArgs, { encoding: 'utf8' });

  if (result.status !== 0 && !options.allowFailure) {
    throw new Error(`${command} ${commandArgs.join(' ')} failed:\n${result.stderr}`);
  }

  return { ok: result.status === 0, stdout: result.stdout.trim() };
}

function git(...commandArgs: string[]) {
  return run('git', commandArgs).stdout;
}

function gh(...commandArgs: string[]) {
  return run('gh', commandArgs).stdout;
}

/** Whether the base branch requires status checks, through a ruleset or classic protection */
function requiresStatusChecks(repo: string, base: string) {
  const rules = run('gh', ['api', `repos/${repo}/rules/branches/${base}`], { allowFailure: true });
  if (rules.ok) {
    const parsed = JSON.parse(rules.stdout) as { type: string }[];
    if (parsed.some((rule) => rule.type === 'required_status_checks')) {
      return true;
    }
  }

  return run('gh', ['api', `repos/${repo}/branches/${base}/protection/required_status_checks`], {
    allowFailure: true,
  }).ok;
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (!git('status', '--porcelain')) {
    console.log('No changes, so no PR.');
    return;
  }

  if (!run('git', ['config', 'user.email'], { allowFailure: true }).ok) {
    git('config', 'user.name', 'github-actions[bot]');
    git('config', 'user.email', '41898283+github-actions[bot]@users.noreply.github.com');
  }

  git('checkout', '-B', args.branch);
  git('add', '-A');
  git('commit', '-m', args.title);

  // Skip the push when the branch already has exactly these changes, so CI doesn't rerun
  const remoteExists = run('git', ['fetch', 'origin', args.branch], { allowFailure: true }).ok;
  const unchanged =
    remoteExists &&
    run('git', ['diff', '--quiet', 'FETCH_HEAD', 'HEAD'], { allowFailure: true }).ok;

  if (unchanged) {
    console.log(`${args.branch} already has these changes.`);
  } else {
    git('push', '--force', 'origin', `HEAD:refs/heads/${args.branch}`);
  }

  const repo = gh('repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner');
  const existing = gh(
    'pr',
    'list',
    '--head',
    args.branch,
    '--base',
    args.base,
    '--state',
    'open',
    '--json',
    'number',
    '--jq',
    '.[0].number // empty',
  );

  let number = existing;
  if (existing) {
    gh('pr', 'edit', existing, '--title', args.title, '--body-file', args.bodyFile);
  } else {
    const url = gh(
      'pr',
      'create',
      '--base',
      args.base,
      '--head',
      args.branch,
      '--title',
      args.title,
      '--body-file',
      args.bodyFile,
    );
    number = url.split('/').at(-1) ?? '';
  }

  for (const label of args.labels) {
    const known = LABELS[label];
    // Fails harmlessly when the label already exists
    run(
      'gh',
      [
        'api',
        `repos/${repo}/labels`,
        '-f',
        `name=${label}`,
        '-f',
        `color=${known?.color ?? 'ededed'}`,
        '-f',
        `description=${known?.description ?? ''}`,
      ],
      { allowFailure: true },
    );
    gh('pr', 'edit', number, '--add-label', label);
  }

  if (!args.autoMerge) {
    run('gh', ['pr', 'merge', number, '--disable-auto'], { allowFailure: true });
  } else if (requiresStatusChecks(repo, args.base)) {
    gh('pr', 'merge', number, '--auto', '--squash');
  } else {
    console.log(
      `::warning::Not enabling auto-merge: ${args.base} doesn't require status checks, so the PR would merge before CI finished.`,
    );
  }

  console.log(`PR #${number}: https://github.com/${repo}/pull/${number}`);
}

main();
