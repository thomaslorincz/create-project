import { readFileSync } from 'node:fs';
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

export function claudeFiles({ packageName, ui }: TemplateOptions): TemplateFiles {
  const claudeMd = fill(readTemplate('CLAUDE.template.md'), {
    projectName: packageName,
    uiStack: ui === 'shadcn' ? 'Tailwind CSS with shadcn/ui' : 'Tailwind CSS',
    styling: readTemplate(`styling-${ui}.md`).trim(),
  });

  return {
    'CLAUDE.md': claudeMd,
    '.claude/settings.json': readTemplate('settings.json'),
  };
}
