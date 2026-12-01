export const KIND_CHOICES = ['web', 'minimal'] as const;
export type Kind = (typeof KIND_CHOICES)[number];

export const UI_CHOICES = ['tailwind', 'shadcn'] as const;
export type UiChoice = (typeof UI_CHOICES)[number];

export interface TemplateOptions {
  bunVersion: string;
  kind: Kind;
  packageName: string;
  /** Only for web projects */
  ui?: UiChoice;
  workerName: string;
}

/** Relative file path → file contents */
export type TemplateFiles = Record<string, string>;

export function json(value: unknown) {
  return `${JSON.stringify(value, null, 2)}\n`;
}
