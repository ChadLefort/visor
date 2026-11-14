import { GITHUB, LATEST_RELEASE } from '../links';

export type Downloads = {
  /** The release's tag, or undefined when the build couldn't look it up. */
  tag?: string;
  mac: string;
  deb: string;
  rpm: string;
  arch: string;
};

type Asset = { name: string; browser_download_url: string };

/** Each package's file. */
const PACKAGES = {
  mac: /\.dmg$/,
  deb: /_amd64\.deb$/,
  rpm: /\.x86_64\.rpm$/,
  arch: /-x86_64\.pkg\.tar\.zst$/,
} as const;

/** Every link goes to the latest release's page until the build knows its files. */
const FALLBACK: Downloads = {
  mac: LATEST_RELEASE,
  deb: LATEST_RELEASE,
  rpm: LATEST_RELEASE,
  arch: LATEST_RELEASE,
};

/** A release's files, one per package; any it lacks fall back to the release page. */
export const pickDownloads = (tag: string, assets: readonly Asset[]): Downloads => {
  // The latest release still carries Team builds beside these; drop this once one without them is.
  const current = assets.filter((asset) => !/team/i.test(asset.name));
  const find = (pattern: RegExp) =>
    current.find((asset) => pattern.test(asset.name))?.browser_download_url ?? LATEST_RELEASE;

  return {
    tag,
    mac: find(PACKAGES.mac),
    deb: find(PACKAGES.deb),
    rpm: find(PACKAGES.rpm),
    arch: find(PACKAGES.arch),
  };
};

/**
 * The latest release's files, looked up while the site builds. Only with a GitHub token, which the
 * deploy provides: the repository is private, and tests and offline builds make no network calls.
 */
export const latestDownloads = async (token = process.env.GITHUB_TOKEN): Promise<Downloads> => {
  if (!token) return FALLBACK;

  const api = GITHUB.replace('https://github.com/', 'https://api.github.com/repos/');
  const response = await fetch(`${api}/releases/latest`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
  });

  if (!response.ok) throw new Error(`Couldn't look up the latest release: ${response.status}`);

  const release = (await response.json()) as { tag_name: string; assets: Asset[] };

  return pickDownloads(release.tag_name, release.assets);
};
