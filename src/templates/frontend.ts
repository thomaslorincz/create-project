import { json, type TemplateFiles, type TemplateOptions } from './types.ts';

export function frontendFiles(options: TemplateOptions): TemplateFiles {
  return {
    'frontend/package.json': frontendPackageJson(options),
    'frontend/vite.config.ts': viteConfig,
    'frontend/tsconfig.json': tsconfig,
    'frontend/tsconfig.app.json': tsconfigApp,
    'frontend/tsconfig.node.json': tsconfigNode,
    'frontend/index.html': indexHtml(options),
    'frontend/src/main.tsx': mainTsx,
    'frontend/src/router.tsx': routerTsx,
    'frontend/src/api.ts': apiTs,
    'frontend/src/pages/HomePage.tsx': options.ui === 'shadcn' ? homePageShadcnTsx : homePageTsx,
    'frontend/src/pages/NotFoundPage.tsx': notFoundPageTsx,
    'frontend/src/index.css': indexCss,
  };
}

function frontendPackageJson({ packageName }: TemplateOptions) {
  return json({
    name: `${packageName}-frontend`,
    version: '0.0.0',
    private: true,
    type: 'module',
    scripts: {
      dev: 'vite',
      build: 'tsc -b && vite build',
      preview: 'vite preview',
      typecheck: 'tsc -b',
      test: 'vitest run --passWithNoTests',
    },
    dependencies: {
      '@tanstack/react-query': '5.107.1',
      react: '19.3.1',
      'react-dom': '19.3.1',
      'react-router': '8.5.1',
    },
    devDependencies: {
      '@babel/core': '7.29.13',
      '@rolldown/plugin-babel': '0.3.1',
      '@tailwindcss/vite': '4.3.5',
      '@types/babel__core': '7.20.5',
      '@types/node': '26.6.6',
      '@types/react': '19.3.0',
      '@types/react-dom': '19.3.0',
      '@vitejs/plugin-react': '6.3.0',
      'babel-plugin-react-compiler': '1.0.0',
      tailwindcss: '4.3.5',
      typescript: '7.0.2',
      vite: '8.3.8',
      vitest: '5.1.0',
    },
  });
}

const viteConfig = `import { fileURLToPath, URL } from 'node:url';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
});
`;

// The paths here are for tools that only read the root tsconfig, such as the shadcn CLI
const tsconfig = json({
  files: [],
  references: [{ path: './tsconfig.app.json' }, { path: './tsconfig.node.json' }],
  compilerOptions: {
    paths: {
      '@/*': ['./src/*'],
    },
  },
});

const sharedCompilerOptions = {
  target: 'es2023',
  module: 'esnext',
  moduleResolution: 'bundler',
  skipLibCheck: true,
  allowImportingTsExtensions: true,
  verbatimModuleSyntax: true,
  moduleDetection: 'force',
  noEmit: true,
  strict: true,
  noUnusedLocals: true,
  noUnusedParameters: true,
  erasableSyntaxOnly: true,
  noFallthroughCasesInSwitch: true,
};

const tsconfigApp = json({
  compilerOptions: {
    tsBuildInfoFile: './node_modules/.tmp/tsconfig.app.tsbuildinfo',
    ...sharedCompilerOptions,
    lib: ['ES2023', 'DOM', 'DOM.Iterable'],
    types: ['vite/client'],
    jsx: 'react-jsx',
    paths: {
      '@/*': ['./src/*'],
    },
  },
  include: ['src'],
});

const tsconfigNode = json({
  compilerOptions: {
    tsBuildInfoFile: './node_modules/.tmp/tsconfig.node.tsbuildinfo',
    ...sharedCompilerOptions,
    lib: ['ES2023'],
    types: ['node'],
  },
  include: ['vite.config.ts'],
});

function indexHtml({ packageName }: TemplateOptions) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${packageName.split('/').at(-1)}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;
}

const mainTsx = `import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import './index.css';
import { router } from './router.tsx';

const queryClient = new QueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
`;

const routerTsx = `import { createBrowserRouter } from 'react-router';
import HomePage from './pages/HomePage.tsx';
import NotFoundPage from './pages/NotFoundPage.tsx';

export const router = createBrowserRouter([
  { path: '/', Component: HomePage },
  { path: '*', Component: NotFoundPage },
]);
`;

const apiTs = `export interface Health {
  ok: boolean;
  message: string;
  env: string;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path);

  if (!response.ok) {
    throw new Error(\`\${response.status} \${response.statusText}\`);
  }

  return (await response.json()) as T;
}

export function getHealth() {
  return getJson<Health>('/api/health');
}
`;

const homePageTsx = `import { useQuery } from '@tanstack/react-query';
import { getHealth } from '@/api.ts';

export default function HomePage() {
  const health = useQuery({ queryKey: ['health'], queryFn: getHealth });

  return (
    <main className="min-h-screen bg-zinc-950 px-6 py-16 text-white">
      <section className="mx-auto flex max-w-3xl flex-col gap-6">
        <p className="text-sm tracking-[0.35em] text-violet-300 uppercase">
          React + Hono + Cloudflare
        </p>
        <h1 className="text-5xl font-semibold tracking-tight">Your project is ready.</h1>
        <p className="text-lg leading-8 text-zinc-300">
          This app uses a React frontend, a Hono backend on Cloudflare Workers, and Bun workspace
          scripts that build and deploy them together.
        </p>
        <p className="text-zinc-400">
          API status:{' '}
          {health.isPending ? 'checking…' : health.isError ? 'unreachable' : health.data.message}
        </p>
        <button
          className="w-fit rounded-full bg-violet-400 px-5 py-3 font-medium text-zinc-950 transition hover:bg-violet-300"
          onClick={() => void health.refetch()}
          type="button"
        >
          Check again
        </button>
      </section>
    </main>
  );
}
`;

const homePageShadcnTsx = `import { useQuery } from '@tanstack/react-query';
import { getHealth } from '@/api.ts';
import { Button } from '@/components/ui/button.tsx';

export default function HomePage() {
  const health = useQuery({ queryKey: ['health'], queryFn: getHealth });

  return (
    <main className="min-h-screen px-6 py-16">
      <section className="mx-auto flex max-w-3xl flex-col gap-6">
        <p className="text-sm tracking-[0.35em] text-muted-foreground uppercase">
          React + Hono + Cloudflare
        </p>
        <h1 className="text-5xl font-semibold tracking-tight">Your project is ready.</h1>
        <p className="text-lg leading-8 text-muted-foreground">
          This app uses a React frontend with shadcn/ui, a Hono backend on Cloudflare Workers, and
          Bun workspace scripts that build and deploy them together.
        </p>
        <p className="text-muted-foreground">
          API status:{' '}
          {health.isPending ? 'checking…' : health.isError ? 'unreachable' : health.data.message}
        </p>
        <Button className="w-fit" onClick={() => void health.refetch()}>
          Check again
        </Button>
      </section>
    </main>
  );
}
`;

const notFoundPageTsx = `import { Link } from 'react-router';

export default function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4">
      <h1 className="text-3xl font-semibold">Page not found</h1>
      <Link className="underline" to="/">
        Go home
      </Link>
    </main>
  );
}
`;

const indexCss = `@import 'tailwindcss';
`;
