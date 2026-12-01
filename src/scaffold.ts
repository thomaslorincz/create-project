import { spawn } from 'node:child_process';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { stdin as input, stdout as output } from 'node:process';
import readline from 'node:readline/promises';
import packageJson from '../package.json';
import { backendFiles } from './templates/backend.ts';
import { claudeFiles } from './templates/claude.ts';
import { frontendFiles } from './templates/frontend.ts';
import { minimalFiles } from './templates/minimal.ts';
import { rootFiles } from './templates/root.ts';
import {
  KIND_CHOICES,
  type Kind,
  type TemplateFiles,
  type TemplateOptions,
  UI_CHOICES,
  type UiChoice,
} from './templates/types.ts';
import { npmVersion } from './templates/versions.ts';
import { checkForUpdate } from './update-check.ts';

interface CliOptions {
  force: boolean;
  help: boolean;
  install: boolean;
  kind?: Kind;
  packageName?: string;
  projectName?: string;
  ui?: UiChoice;
}

interface ScaffoldOptions extends TemplateOptions {
  force: boolean;
  install: boolean;
  targetDir: string;
}

export async function run(argv: string[]) {
  const options = await getOptions(argv);

  if (options.help) {
    printHelp();
    return;
  }

  const updateExitCode = await checkForUpdate(argv);

  if (updateExitCode !== undefined) {
    process.exitCode = updateExitCode;
    return;
  }

  const projectName = options.projectName ?? (await promptProjectName());
  const targetDir = path.resolve(process.cwd(), projectName);
  const packageName = options.packageName ?? toPackageName(path.basename(targetDir));

  validatePackageName(packageName);

  const kind = options.kind ?? (await promptKind());

  if (kind !== 'web' && options.ui) {
    throw new Error('--ui only applies to --kind web.');
  }

  const ui = kind === 'web' ? (options.ui ?? (await promptUi())) : undefined;

  const scaffoldOptions: ScaffoldOptions = {
    bunVersion: Bun.version,
    force: options.force,
    install: options.install,
    kind,
    packageName,
    targetDir,
    ui,
    workerName: toWorkerName(packageName),
  };

  await scaffold(scaffoldOptions);
  printNextSteps(scaffoldOptions);
}

async function getOptions(argv: string[]): Promise<CliOptions> {
  const options: CliOptions = {
    force: false,
    help: false,
    install: true,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }

    if (arg === '--force' || arg === '-f') {
      options.force = true;
      continue;
    }

    if (arg === '--no-install') {
      options.install = false;
      continue;
    }

    const [flag, inlineValue] = arg.split(/=(.*)/s, 2);

    if (flag === '--name' || flag === '--ui' || flag === '--kind') {
      const value = inlineValue ?? argv[index + 1];

      if (!value) {
        throw new Error(`Expected a value after ${flag}.`);
      }
      if (inlineValue === undefined) {
        index += 1;
      }

      if (flag === '--name') {
        options.packageName = value;
      } else if (flag === '--kind') {
        options.kind = parseKind(value);
      } else {
        options.ui = parseUi(value);
      }
      continue;
    }

    if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    }

    if (options.projectName) {
      throw new Error(`Unexpected argument: ${arg}`);
    }

    options.projectName = arg;
  }

  return options;
}

async function promptProjectName() {
  const rl = readline.createInterface({ input, output });

  try {
    const answer = await rl.question('Project name: ');
    const projectName = answer.trim();

    if (!projectName) {
      throw new Error('Project name is required.');
    }

    return projectName;
  } finally {
    rl.close();
  }
}

async function promptKind(): Promise<Kind> {
  if (!input.isTTY) {
    return 'web';
  }

  const rl = readline.createInterface({ input, output });

  try {
    console.log('\nKind:');
    console.log('  web     - Full stack: Vite React frontend and a Cloudflare Worker backend');
    console.log("  minimal - Bun + TypeScript, for anything that isn't a web app");

    const answer = await rl.question('\nSelect kind (Enter for web): ');
    return answer.trim() ? parseKind(answer.trim()) : 'web';
  } finally {
    rl.close();
  }
}

function parseKind(value: string): Kind {
  const kind = value.toLowerCase();

  if (KIND_CHOICES.some((choice) => choice === kind)) {
    return kind as Kind;
  }

  throw new Error(`Unknown kind "${value}". Use: ${KIND_CHOICES.join(', ')}.`);
}

async function promptUi(): Promise<UiChoice> {
  if (!input.isTTY) {
    return 'tailwind';
  }

  const rl = readline.createInterface({ input, output });

  try {
    console.log('\nUI:');
    console.log('  tailwind - Plain Tailwind CSS');
    console.log('  shadcn   - Tailwind CSS with shadcn/ui, for apps that need design work');

    const answer = await rl.question('\nSelect UI (Enter for tailwind): ');
    return answer.trim() ? parseUi(answer.trim()) : 'tailwind';
  } finally {
    rl.close();
  }
}

function parseUi(value: string): UiChoice {
  const ui = value.toLowerCase();

  if (UI_CHOICES.some((choice) => choice === ui)) {
    return ui as UiChoice;
  }

  throw new Error(`Unknown UI "${value}". Use: ${UI_CHOICES.join(', ')}.`);
}

async function scaffold(options: ScaffoldOptions) {
  await prepareTargetDirectory(options);
  await writeFiles(options.targetDir, projectFiles(options));

  if (options.install) {
    await runCommand('bun', ['install'], options.targetDir);
    await runPostInstallCommands(options);
  }
}

function projectFiles(options: TemplateOptions): TemplateFiles {
  const files = { ...rootFiles(options), ...claudeFiles(options) };

  if (options.kind === 'minimal') {
    return { ...files, ...minimalFiles(options) };
  }

  return { ...files, ...backendFiles(options), ...frontendFiles(options) };
}

async function prepareTargetDirectory({ force, targetDir }: ScaffoldOptions) {
  const exists = await pathExists(targetDir);

  if (!exists) {
    await mkdir(targetDir, { recursive: true });
    return;
  }

  const entries = await readdir(targetDir);

  if (entries.length === 0) {
    return;
  }

  if (!force) {
    throw new Error(`${targetDir} is not empty. Re-run with --force to overwrite it.`);
  }

  const cwd = process.cwd();
  const relativeCwd = path.relative(targetDir, cwd);
  const containsCwd =
    relativeCwd !== '' && !relativeCwd.startsWith('..') && !path.isAbsolute(relativeCwd);

  if (containsCwd || targetDir === path.parse(targetDir).root || targetDir === os.homedir()) {
    throw new Error(`Refusing to overwrite ${targetDir}. Choose a project directory instead.`);
  }

  // Clear the contents rather than the directory itself, so a target of "." keeps the shell's cwd valid
  await Promise.all(
    entries.map((entry) => rm(path.join(targetDir, entry), { force: true, recursive: true })),
  );
}

async function writeFiles(targetDir: string, files: Record<string, string>) {
  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(targetDir, relativePath);

    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, contents);
  }
}

async function runPostInstallCommands(options: ScaffoldOptions) {
  if (options.ui === 'shadcn') {
    await runCommand('bunx', shadcnInitArgs(), path.join(options.targetDir, 'frontend'));
  }
  if (options.kind === 'web') {
    await runCommand('bun', ['run', 'cf-typegen'], path.join(options.targetDir, 'backend'));
  }

  await runCommand('bun', ['run', 'fmt'], options.targetDir);
}

function shadcnInitArgs() {
  return [
    `shadcn@${npmVersion('shadcn')}`,
    'init',
    '--template=vite',
    '--base=radix',
    '--preset=nova',
    '--no-monorepo',
    '--no-rtl',
    '--yes',
  ];
}

async function runCommand(command: string, args: string[], cwd: string) {
  console.log(`\n> ${[command, ...args].join(' ')}`);

  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`${command} exited with code ${code ?? 'unknown'}.`));
    });
  });
}

async function pathExists(filePath: string) {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

function toPackageName(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-~/@.]/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toWorkerName(packageName: string) {
  const unscopedName = packageName.includes('/')
    ? (packageName.split('/').at(-1) as string)
    : packageName;

  return unscopedName
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

function validatePackageName(packageName: string) {
  if (!packageName) {
    throw new Error('Could not infer a valid package name.');
  }

  const validPackageName = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

  if (!validPackageName.test(packageName)) {
    throw new Error(`Invalid package name: ${packageName}`);
  }
}

function printHelp() {
  console.log(`create-project ${packageJson.version}

Usage:
  create-project <project-name> [options]

Options:
  --name <package-name>       Override the generated package name
  --kind <kind>               web (default) | minimal
  --ui <ui>                   tailwind (default) | shadcn, for web projects
  --force, -f                 Overwrite a non-empty target directory
  --no-install                Skip bun install after scaffolding
  --help, -h                  Show this help message
`);
}

function printNextSteps(options: ScaffoldOptions) {
  const relativeTarget = path.relative(process.cwd(), options.targetDir) || '.';

  if (options.kind === 'minimal') {
    const installSteps = options.install ? '' : '  bun install\n  bun run fmt\n';
    console.log(`
Done. Next steps:

  cd ${relativeTarget}
${installSteps}  bun run start
`);
    return;
  }

  const shadcnStep =
    options.ui === 'shadcn' ? `  (cd frontend && bunx ${shadcnInitArgs().join(' ')})\n` : '';
  const installSteps = options.install
    ? ''
    : `  bun install
${shadcnStep}  bun run --cwd backend cf-typegen
  bun run fmt
`;

  console.log(`
Done. Next steps:

  cd ${relativeTarget}
${installSteps}  supabase init && supabase start
  bun run dev

See README.md for migrations and deploying.
`);
}
