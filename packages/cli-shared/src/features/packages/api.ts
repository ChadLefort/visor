import { readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { getUpgradeCommand } from '@visor/cli-shared/managed/plan';
import { runCapture } from '@visor/cli-shared/process/shell';
import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

export type InstalledPackage = {
  name: string;
  current: string;
  type: 'dep' | 'devDep';
};

export type OutdatedInfo = {
  current?: string;
  wanted: string;
  latest: string;
};

export type PackageMetadata = {
  npmUrl: string;
  repositoryUrl?: string;
  githubRepo?: string;
  homepage?: string;
};

export type GitHubRelease = {
  tagName: string;
  name: string;
  body: string;
  publishedAt: string;
  url: string;
};

const DependenciesSchema = z.catch(z.record(z.string(), z.unknown()), {});

const PackageDependenciesSchema = z.catch(
  z.object({ dependencies: DependenciesSchema, devDependencies: DependenciesSchema }),
  { dependencies: {}, devDependencies: {} },
);

const VersionSchema = z.string();

const GitHubReleasesSchema = z.array(
  z.object({
    tag_name: z.string(),
    name: z.nullable(z.string()),
    body: z.nullable(z.string()),
    published_at: z.string(),
    html_url: z.string(),
  }),
);

export const getInstalledPackages = (cwd = '.'): InstalledPackage[] => {
  const pkgPath = join(cwd, 'package.json');
  const raw = readFileSync(pkgPath, 'utf8');
  const pkg = z.parse(PackageDependenciesSchema, JSON.parse(raw));
  const results: InstalledPackage[] = [];

  for (const [type, dependencies] of [
    ['dep', pkg.dependencies],
    ['devDep', pkg.devDependencies],
  ] as const) {
    for (const [name, value] of Object.entries(dependencies)) {
      const version = z.safeParse(VersionSchema, value);

      if (version.success) {
        results.push({ name, current: version.data.replace(/^[\^~]/, ''), type });
      }
    }
  }

  return results.sort((a, b) => a.name.localeCompare(b.name));
};

const OutdatedEntrySchema = z.object({
  current: z.optional(z.string()),
  wanted: z.string(),
  latest: z.string(),
  dependent: z.optional(z.string()),
});

const OutdatedValueSchema = z.union([OutdatedEntrySchema, z.array(OutdatedEntrySchema)]);

export const getOutdatedPackages = async (cwd = '.'): Promise<Record<string, OutdatedInfo>> => {
  const result = await runCapture('npm', ['outdated', '--json'], { cwd });

  if (!result.stdout.trim()) return {};

  try {
    const parsed = z.safeParse(JsonObjectSchema, JSON.parse(result.stdout));

    if (!parsed.success) return {};

    // oxlint-disable-next-line visor/comments
    // A workspaces root lists one entry per dependent and names its own after its directory.
    const dependent = basename(resolve(cwd));
    const outdated: Record<string, OutdatedInfo> = {};

    for (const [name, value] of Object.entries(parsed.data)) {
      const entry = z.safeParse(OutdatedValueSchema, value);

      if (!entry.success) continue;

      const entries = [entry.data].flat();
      const picked = entries.find((item) => item.dependent === dependent) ?? entries[0];

      if (picked) {
        outdated[name] = { current: picked.current, wanted: picked.wanted, latest: picked.latest };
      }
    }

    return outdated;
  } catch {
    return {};
  }
};

type SemVer = {
  major: number;
  minor: number;
  patch: number;
  pre: string;
};

export const parseSemver = (v: string): SemVer | null => {
  const clean = v.replace(/^v/, '');
  const match = clean.match(/^(\d+)\.(\d+)\.(\d+)(.*)$/);

  if (!match) return null;

  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
    pre: match[4] || '',
  };
};

const compareSemver = (a: SemVer, b: SemVer): number => {
  if (a.major !== b.major) return a.major - b.major;

  if (a.minor !== b.minor) return a.minor - b.minor;

  return a.patch - b.patch;
};

const formatSemver = (v: SemVer): string => `${v.major}.${v.minor}.${v.patch}`;

const semverBumpType = (current: SemVer, target: SemVer): string => {
  if (target.major > current.major) return 'major';

  if (target.minor > current.minor) return 'minor';

  return 'patch';
};

const VersionsSchema = z.union([VersionSchema, z.array(z.catch(VersionSchema, ''))]);

export const getNewerVersions = async (
  packageName: string,
  currentVersion: string,
): Promise<string[]> => {
  const result = await runCapture('npm', ['view', packageName, 'versions', '--json']);

  if (!result.stdout.trim()) return [];

  try {
    const versions = z.safeParse(VersionsSchema, JSON.parse(result.stdout));
    const allVersions = versions.success ? [versions.data].flat() : [];
    const current = parseSemver(currentVersion);

    if (!current) return [];

    return allVersions
      .map(parseSemver)
      .filter((v): v is SemVer => v !== null && v.pre === '' && compareSemver(v, current) > 0)
      .sort(compareSemver)
      .reverse()
      .map(formatSemver);
  } catch {
    return [];
  }
};

export const getVersionBumpLabel = (currentVersion: string, targetVersion: string): string => {
  const current = parseSemver(currentVersion);
  const target = parseSemver(targetVersion);

  if (!current || !target) return '';

  return semverBumpType(current, target);
};

const PackageViewSchema = z.object({
  repository: z.catch(
    z.optional(z.union([z.string(), z.object({ url: z.optional(z.string()) })])),
    undefined,
  ),
  homepage: z.catch(z.optional(z.string()), undefined),
});

export const getPackageMetadata = async (name: string): Promise<PackageMetadata> => {
  const result = await runCapture('npm', ['view', name, '--json']);
  const npmUrl = `https://npmx.dev/package/${name}`;

  if (!result.stdout.trim()) return { npmUrl };

  try {
    const parsed = z.safeParse(PackageViewSchema, JSON.parse(result.stdout));

    if (!parsed.success) return { npmUrl };

    const { repository, homepage } = parsed.data;
    const repoUrl = typeof repository === 'string' ? repository : repository?.url;

    const githubRepo = repoUrl ? parseGitHubRepo(repoUrl) : undefined;

    const repositoryUrl = githubRepo
      ? `https://github.com/${githubRepo}`
      : repoUrl
          ?.replace(/^git\+/, '')
          .replace(/^ssh:\/\/git@/, 'https://')
          .replace(/\.git$/, '');

    return {
      npmUrl,
      repositoryUrl,
      githubRepo,
      homepage,
    };
  } catch {
    return { npmUrl };
  }
};

const parseGitHubRepo = (url: string): string | undefined => {
  const match = url.match(/github\.com[/:]([^/]+)\/([^/.#]+)/);

  if (match) return `${match[1]}/${match[2]}`;

  const shortMatch = url.match(/^github:([^#]+)/);

  if (shortMatch) return shortMatch[1];

  return undefined;
};

export const getGitHubReleases = async (
  ownerRepo: string,
  count = 10,
): Promise<GitHubRelease[]> => {
  try {
    const response = await fetch(
      `https://api.github.com/repos/${ownerRepo}/releases?per_page=${count}`,
      {
        headers: { Accept: 'application/vnd.github.v3+json', 'User-Agent': 'visor-cli' },
      },
    );

    if (!response.ok) return [];

    const parsed = z.safeParse(GitHubReleasesSchema, await response.json());

    if (!parsed.success) return [];

    return parsed.data.map((r) => ({
      tagName: r.tag_name,
      name: r.name || r.tag_name,
      body: r.body || '',
      publishedAt: r.published_at,
      url: r.html_url,
    }));
  } catch {
    return [];
  }
};

// OSC 8 lets supporting terminals render a clickable label.
export const ansiLink = (text: string, url: string): string => {
  return `\u001b]8;;${url}\u0007${text}\u001b]8;;\u0007`;
};

export const stripMarkdown = (text: string): string => {
  return text
    .replaceAll(/^#{1,6}\s+/gm, '')
    .replaceAll(/\*\*(.+?)\*\*/g, '$1')
    .replaceAll(/\*(.+?)\*/g, '$1')
    .replaceAll(/`(.+?)`/g, '$1')
    .replaceAll(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replaceAll(/^>\s?/gm, '  ')
    .replaceAll('\r\n', '\n');
};

export const upgradePackage = async (
  name: string,
  version: string,
  isDev: boolean,
  cwd = '.',
): Promise<{ ok: boolean; output: string }> => {
  const { command, args } = getUpgradeCommand(cwd, name, version, isDev);
  const result = await runCapture(command, args, { cwd });

  return {
    ok: result.exitCode === 0,
    output: result.exitCode === 0 ? result.stdout : result.stderr || result.stdout,
  };
};
