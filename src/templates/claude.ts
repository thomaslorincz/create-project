import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { TemplateFiles, TemplateOptions } from './types.ts';

// The master Claude Code rules and settings for new projects, as plain files in ./claude
const claudeDir = path.join(import.meta.dir, 'claude');

function readTemplate(fileName: string) {
  return readFileSync(path.join(claudeDir, fileName), 'utf8');
}

/** Replaces each {{key}}, and throws on a placeholder with no value so none reach a project */
function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{\{(\w+)\}\}/g, (placeholder, key: string) => {
    const value = values[key];

    if (value === undefined) {
      throw new Error(`No value for ${placeholder} in the CLAUDE.md template.`);
    }

    return value;
  });
}

/** Every file under ./claude/skills, copied to .claude/skills */
function skillFiles(): TemplateFiles {
  const entries = readdirSync(path.join(claudeDir, 'skills'), {
    recursive: true,
    withFileTypes: true,
  });

  return Object.fromEntries(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const filePath = path.join(entry.parentPath, entry.name);
        const relativePath = path.relative(claudeDir, filePath).split(path.sep).join('/');
        return [`.claude/${relativePath}`, readFileSync(filePath, 'utf8')];
      }),
  );
}

/** The kind-specific parts of the CLAUDE.md template */
function sections({ kind, ui = 'tailwind' }: TemplateOptions) {
  if (kind === 'minimal') {
    return { project: readTemplate('project-minimal.md').trim(), stack: '' };
  }

  return {
    project: fill(readTemplate('project-web.md'), {
      uiStack: ui === 'shadcn' ? 'Tailwind CSS with shadcn/ui' : 'Tailwind CSS',
    }).trim(),
    stack: fill(readTemplate('stack-web.md'), {
      styling: readTemplate(`styling-${ui}.md`).trim(),
    }).trim(),
  };
}

export function claudeFiles(options: TemplateOptions): TemplateFiles {
  const claudeMd = fill(readTemplate('CLAUDE.template.md'), {
    projectName: options.packageName,
    ...sections(options),
  });

  return {
    // An empty section leaves extra blank lines behind
    'CLAUDE.md': `${claudeMd.replace(/\n{3,}/g, '\n\n').trimEnd()}\n`,
    '.claude/settings.json': readTemplate('settings.json'),
    ...skillFiles(),
  };
}
