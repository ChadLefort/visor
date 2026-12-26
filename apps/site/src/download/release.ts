import { LATEST_RELEASE_API } from '@visor/shared/site';
import { keepValid } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { LATEST_RELEASE } from '../links';

export type Downloads = {
  mac: string;
  deb: string;
  rpm: string;
  arch: string;
  windows?: string | undefined;
  terminalMac: string;
  terminalX64: string;
  terminalArm64: string;
};

const AssetSchema = z.object({ name: z.string(), browser_download_url: z.string() });

const ReleaseSchema = z.object({ assets: z.array(z.unknown()) });

type Asset = z.infer<typeof AssetSchema>;

const PACKAGES = {
  mac: /\.dmg$/,
  deb: /_amd64\.deb$/,
  rpm: /\.x86_64\.rpm$/,
  arch: /-x86_64\.pkg\.tar\.zst$/,
  windows: /-windows-x64\.zip$/,
  terminalMac: /-macos-arm64\.tar\.gz$/,
  terminalX64: /-linux-x64\.tar\.gz$/,
  terminalArm64: /-linux-arm64\.tar\.gz$/,
} as const;

const pickDownloads = (assets: readonly Asset[]): Downloads => {
  const held = (pattern: RegExp) =>
    assets.find((asset) => pattern.test(asset.name))?.browser_download_url;

  const find = (pattern: RegExp) => held(pattern) ?? LATEST_RELEASE;

  return {
    mac: find(PACKAGES.mac),
    deb: find(PACKAGES.deb),
    rpm: find(PACKAGES.rpm),
    arch: find(PACKAGES.arch),
    windows: held(PACKAGES.windows),
    terminalMac: find(PACKAGES.terminalMac),
    terminalX64: find(PACKAGES.terminalX64),
    terminalArm64: find(PACKAGES.terminalArm64),
  };
};

const readDownloads = async (response: Response) => {
  const release = ReleaseSchema.parse(await response.json());

  const assets = keepValid(release.assets, AssetSchema, ({ index, problem }) => {
    console.warn(`Release asset ${index} was skipped: ${problem}`);
  });

  return pickDownloads(assets);
};

// oxlint-disable-next-line visor/comments -- GitHub answers 404 before the first release
/**
 * The latest release's files, looked up while the site builds. Only with a GitHub token, which the
 * deploy provides, so tests and offline builds make no network calls.
 * A repository with no release yet answers 404, and the links go to the release page.
 */
export const latestDownloads = async (token = process.env.GITHUB_TOKEN): Promise<Downloads> => {
  if (!token) return pickDownloads([]);

  const response = await fetch(LATEST_RELEASE_API, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
  });

  if (response.status === 404) return pickDownloads([]);

  if (!response.ok) throw new Error(`Couldn't look up the latest release: ${response.status}`);

  return readDownloads(response);
};

// oxlint-disable-next-line visor/comments -- GitHub's limit for lookups without a token
/**
 * The newest release's files, looked up by the visitor's browser, since a release can come out after
 * the last deploy. GitHub answers one address 60 times an hour. Without an answer, the links the
 * page was deployed with stay.
 */
export const newestDownloads = async (deployed: Downloads): Promise<Downloads> => {
  try {
    const response = await fetch(LATEST_RELEASE_API, {
      headers: { accept: 'application/vnd.github+json' },
    });

    return response.ok ? await readDownloads(response) : deployed;
  } catch {
    return deployed;
  }
};
