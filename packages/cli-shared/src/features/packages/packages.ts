import {
  getGitHubReleases,
  getInstalledPackages,
  getNewerVersions,
  getOutdatedPackages,
  getPackageMetadata,
} from './api';
import type { GitHubRelease, InstalledPackage, OutdatedInfo, PackageMetadata } from './api';

export const PACKAGES_KEY = ['packages'];

export type PackageStatus = InstalledPackage & { outdated?: OutdatedInfo };

export type PackageDetail = {
  metadata: PackageMetadata;
  releases: GitHubRelease[];
  versions: string[];
};

export const readPackages = async (): Promise<PackageStatus[]> => {
  const packages = getInstalledPackages();
  const outdated = await getOutdatedPackages();

  return packages.map((pkg) => ({ ...pkg, outdated: outdated[pkg.name] }));
};

export const readPackageDetail = async ({
  name,
  current,
}: InstalledPackage): Promise<PackageDetail> => {
  const { versions, ...metadata } = await getPackageMetadata(name);

  return {
    metadata,
    releases: metadata.githubRepo ? await getGitHubReleases(metadata.githubRepo) : [],
    versions: getNewerVersions(versions, current),
  };
};
