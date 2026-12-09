import { readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { getOutdatedCommand, getUpgradeCommand } from '@visor/cli-shared/managed/plan';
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

// oxlint-disable-next-line visor/comments -- bun outdated output format
// bun outdated has no JSON output, only a table drawn with `|`, or with box characters and colors
// when FORCE_COLOR is set. It marks a dev, peer or optional dependency after the name.
const readBunOutdated = (stdout: string): Record<string, OutdatedInfo> => {
  const [head = [], ...rows] = Bun.stripANSI(stdout)
    .split('\n')
    .map((line) =>
      line
        .split(/[|│]/)
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .filter((cells) => cells.some((cell) => !/^-*$/.test(cell)));

  const [name, current, wanted, latest] = ['Package', 'Current', 'Update', 'Latest'].map((title) =>
    head.indexOf(title),
  );

  const outdated: Record<string, OutdatedInfo> = {};

  for (const row of rows) {
    const entry = z.safeParse(OutdatedEntrySchema, {
      current: row[current] || undefined,
      wanted: row[wanted],
      latest: row[latest],
    });

    const pkg = row[name]?.replace(/ \((?:dev|peer|optional)\)$/, '');

    if (pkg && entry.success) outdated[pkg] = entry.data;
  }

  return outdated;
};

const readJsonOutdated = (stdout: string, cwd: string): Record<string, OutdatedInfo> => {
  try {
    const parsed = z.safeParse(JsonObjectSchema, JSON.parse(stdout));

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

export const getOutdatedPackages = async (cwd = '.'): Promise<Record<string, OutdatedInfo>> => {
  const { command, args, manager } = getOutdatedCommand(cwd);
  const result = await runCapture(command, args, { cwd });

  if (!result.stdout.trim()) return {};

  return manager === 'bun' ? readBunOutdated(result.stdout) : readJsonOutdated(result.stdout, cwd);
};

// oxlint-disable-next-line visor/comments -- Bun.semver behavior
// Bun.semver.order throws on an empty version and orders anything else it can't read, so it only
// sees these. Only a plain release is offered as newer.
const VERSION = /^v?(\d+)\.(\d+)\.\d+(?:[-+][\w.-]+)?$/;
const RELEASE = /^v?\d+\.\d+\.\d+$/;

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

    if (!VERSION.test(currentVersion)) return [];

    return allVersions
      .filter((version) => RELEASE.test(version) && Bun.semver.order(version, currentVersion) > 0)
      .sort((a, b) => Bun.semver.order(b, a))
      .map((version) => version.replace(/^v/, ''));
  } catch {
    return [];
  }
};

export const getVersionBumpLabel = (currentVersion: string, targetVersion: string): string => {
  const current = VERSION.exec(currentVersion)?.slice(1).map(Number);
  const target = VERSION.exec(targetVersion)?.slice(1).map(Number);

  if (!current || !target) return '';

  if (target[0] > current[0]) return 'major';

  if (target[1] > current[1]) return 'minor';

  return 'patch';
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

// oxlint-disable-next-line visor/comments -- untrusted registry data reaches gh api with the user's token
// The registry's repository field is the package author's to write, and `gh api` sends the user's
// GitHub token, so only a plain owner/repo goes into its path.
const GITHUB_REPO = /^[\w-]+\/(?!\.\.?$)[\w.-]+$/;

const parseGitHubRepo = (url: string): string | undefined => {
  const match = url.match(/github\.com[/:]([^/]+)\/([^/.#]+)/);
  const repo = match ? `${match[1]}/${match[2]}` : url.match(/^github:([^#]+)/)?.[1];

  return repo && GITHUB_REPO.test(repo) ? repo : undefined;
};

export const getGitHubReleases = async (
  ownerRepo: string,
  count = 10,
): Promise<GitHubRelease[]> => {
  try {
    const result = await runCapture('gh', ['api', `repos/${ownerRepo}/releases?per_page=${count}`]);

    if (result.exitCode !== 0) return [];

    const parsed = z.safeParse(GitHubReleasesSchema, JSON.parse(result.stdout));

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
