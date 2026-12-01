import versions from './versions.json';

// Every version the templates pin lives in versions.json, so scripts/deps.ts can update them

export type NpmPackage = keyof typeof versions.npm;
export type GitHubAction = keyof typeof versions.githubActions;

/** `{ name: version }` for package.json dependencies, in the order given */
export function pin(...names: NpmPackage[]): Record<string, string> {
  return Object.fromEntries(names.map((name) => [name, versions.npm[name]]));
}

export function npmVersion(name: NpmPackage) {
  return versions.npm[name];
}

/** `owner/repo@ref` for a workflow's `uses:` */
export function action(name: GitHubAction) {
  return `${name}@${versions.githubActions[name]}`;
}

export const compatibilityDate = versions.cloudflareCompatibilityDate;
