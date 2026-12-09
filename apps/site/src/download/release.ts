import { GITHUB } from '@visor/shared/site';
import { keepValid } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { LATEST_RELEASE } from '../links';

export type Downloads = {
  mac: string;
  deb: string;
  rpm: string;
  arch: string;
};

const AssetSchema = z.object({ name: z.string(), browser_download_url: z.string() });

const ReleaseSchema = z.object({ assets: z.array(z.unknown()) });

type Asset = z.infer<typeof AssetSchema>;

const PACKAGES = {
  mac: /\.dmg$/,
  deb: /_amd64\.deb$/,
  rpm: /\.x86_64\.rpm$/,
  arch: /-x86_64\.pkg\.tar\.zst$/,
} as const;

export const pickDownloads = (assets: readonly Asset[]): Downloads => {
  const find = (pattern: RegExp) =>
    assets.find((asset) => pattern.test(asset.name))?.browser_download_url ?? LATEST_RELEASE;

  return {
    mac: find(PACKAGES.mac),
    deb: find(PACKAGES.deb),
    rpm: find(PACKAGES.rpm),
    arch: find(PACKAGES.arch),
  };
};

/**
 * The latest release's files, looked up while the site builds. Only with a GitHub token, which the
 * deploy provides: the repository is private, and tests and offline builds make no network calls.
 * A repository with no release yet answers 404, and the links go to the release page.
 */
export const latestDownloads = async (token = process.env.GITHUB_TOKEN): Promise<Downloads> => {
  if (!token) return pickDownloads([]);

  const api = GITHUB.replace('https://github.com/', 'https://api.github.com/repos/');

  const response = await fetch(`${api}/releases/latest`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
  });

  if (response.status === 404) return pickDownloads([]);

  if (!response.ok) throw new Error(`Couldn't look up the latest release: ${response.status}`);

  const release = ReleaseSchema.parse(await response.json());

  const assets = keepValid(release.assets, AssetSchema, ({ index, problem }) => {
    console.warn(`Release asset ${index} was skipped: ${problem}`);
  });

  return pickDownloads(assets);
};
