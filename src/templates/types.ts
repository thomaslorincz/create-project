export const UI_CHOICES = ['tailwind', 'shadcn'] as const;
export type UiChoice = (typeof UI_CHOICES)[number];

export interface TemplateOptions {
  bunVersion: string;
  packageName: string;
  ui: UiChoice;
  workerName: string;
}

/** Relative file path → file contents */
export type TemplateFiles = Record<string, string>;

export function json(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`;
}
