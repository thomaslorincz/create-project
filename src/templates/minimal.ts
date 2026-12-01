import { json, type TemplateFiles, type TemplateOptions } from './types.ts';
import { pin } from './versions.ts';

/** A Bun + TypeScript project for anything that isn't a web app: scripts, CLIs, libraries */
export function minimalFiles(options: TemplateOptions): TemplateFiles {
  return {
    'package.json': packageJson(options),
    'tsconfig.json': tsconfig,
    'src/index.ts': indexTs,
    'src/index.test.ts': indexTestTs,
    'README.md': readme(options),
  };
}

function packageJson({ bunVersion, packageName }: TemplateOptions) {
  return json({
    name: packageName,
    private: true,
    type: 'module',
    scripts: {
      start: 'bun run src/index.ts',
      typecheck: 'tsc --noEmit',
      test: 'bun test',
      lint: 'oxlint --type-aware .',
      'lint:fix': 'oxlint --type-aware --fix .',
      fmt: 'oxfmt .',
      'fmt:check': 'oxfmt --check .',
    },
    devDependencies: pin('@types/bun', 'oxfmt', 'oxlint', 'oxlint-tsgolint', 'typescript'),
    engines: {
      bun: `>=${bunVersion}`,
    },
    packageManager: `bun@${bunVersion}`,
  });
}

const tsconfig = json({
  compilerOptions: {
    target: 'esnext',
    lib: ['esnext'],
    module: 'preserve',
    moduleResolution: 'bundler',
    moduleDetection: 'force',
    resolveJsonModule: true,
    allowImportingTsExtensions: true,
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
    types: ['bun'],
  },
  include: ['src'],
});

const indexTs = `export function greet(name: string) {
  return \`Hello, \${name}!\`;
}

if (import.meta.main) {
  console.log(greet('world'));
}
`;

const indexTestTs = `import { describe, expect, it } from 'bun:test';
import { greet } from './index.ts';

describe('greet', () => {
  it('greets by name', () => {
    expect(greet('world')).toBe('Hello, world!');
  });
});
`;

function readme({ packageName }: TemplateOptions) {
  return `# ${packageName}

A [Bun](https://bun.sh) + TypeScript project.

## Development

\`\`\`sh
bun install
bun run start
\`\`\`

## Scripts

- \`bun run start\`: run \`src/index.ts\`.
- \`bun run test\`: run the tests with \`bun test\`.
- \`bun run typecheck\`: typecheck the project.
- \`bun run lint\`: run oxlint with type-aware rules.
- \`bun run fmt\`: run oxfmt.
`;
}
