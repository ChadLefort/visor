import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getUpgradeCommand } from '@visor/cli-shared/managed/plan';
import { runCapture } from '@visor/cli-shared/utils/shell';

export type InstalledPackage = {
  name: string;
  current: string;
  type: 'dep' | 'devDep';
};

export type OutdatedInfo = {
  current: string;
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const getInstalledPackages = (cwd = '.'): InstalledPackage[] => {
  const pkgPath = join(cwd, 'package.json');
  const raw = readFileSync(pkgPath, 'utf-8');
  const parsed: unknown = JSON.parse(raw);
  const pkg = isRecord(parsed) ? parsed : {};
  const results: InstalledPackage[] = [];

  if (isRecord(pkg.dependencies)) {
    for (const [name, version] of Object.entries(pkg.dependencies)) {
      if (typeof version === 'string') {
        results.push({ name, current: version.replace(/^[\^~]/, ''), type: 'dep' });
      }
    }
  }

  if (isRecord(pkg.devDependencies)) {
    for (const [name, version] of Object.entries(pkg.devDependencies)) {
      if (typeof version === 'string') {
        results.push({ name, current: version.replace(/^[\^~]/, ''), type: 'devDep' });
      }
    }
  }

  return results.sort((a, b) => a.name.localeCompare(b.name));
};

export const getOutdatedPackages = async (cwd = '.'): Promise<Record<string, OutdatedInfo>> => {
  const result = await runCapture('npm', ['outdated', '--json'], { cwd });

  if (!result.stdout.trim()) return {};

  try {
    const parsed: unknown = JSON.parse(result.stdout);

    if (!isRecord(parsed)) return {};

    const outdated: Record<string, OutdatedInfo> = {};

    for (const [name, value] of Object.entries(parsed)) {
      if (
        isRecord(value) &&
        typeof value.current === 'string' &&
        typeof value.wanted === 'string' &&
        typeof value.latest === 'string'
      ) {
        outdated[name] = { current: value.current, wanted: value.wanted, latest: value.latest };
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

export const getNewerVersions = async (
  packageName: string,
  currentVersion: string,
): Promise<string[]> => {
  const result = await runCapture('npm', ['view', packageName, 'versions', '--json']);

  if (!result.stdout.trim()) return [];

  try {
    const parsed: unknown = JSON.parse(result.stdout);
    const rawVersions = Array.isArray(parsed) ? parsed : [parsed];
    const allVersions = rawVersions.filter((value): value is string => typeof value === 'string');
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

export const getPackageMetadata = async (name: string): Promise<PackageMetadata> => {
  const result = await runCapture('npm', ['view', name, '--json']);
  const npmUrl = `https://npmx.dev/package/${name}`;

  if (!result.stdout.trim()) return { npmUrl };

  try {
    const data: unknown = JSON.parse(result.stdout);

    if (!isRecord(data)) return { npmUrl };

    let repoUrl: string | undefined;

    if (typeof data.repository === 'string') {
      repoUrl = data.repository;
    } else if (isRecord(data.repository) && typeof data.repository.url === 'string') {
      repoUrl = data.repository.url;
    }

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
      homepage: typeof data.homepage === 'string' ? data.homepage : undefined,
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

    const data = (await response.json()) as Array<{
      tag_name: string;
      name: string | null;
      body: string | null;
      published_at: string;
      html_url: string;
    }>;

    return data.map((r) => ({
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
