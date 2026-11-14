import type {
  GitHubRelease,
  InstalledPackage,
  OutdatedInfo,
  PackageMetadata,
} from '@visor/cli-shared/features/packages/api';

export type Step =
  | 'select-package'
  | 'loading-detail'
  | 'package-detail'
  | 'select-version'
  | 'confirm'
  | 'running'
  | 'result';

export type PackageWithStatus = InstalledPackage & {
  outdated?: OutdatedInfo;
};

export type PackageUpgradeState = {
  selectedPkg: PackageWithStatus | null;
  newerVersions: string[];
  metadata: PackageMetadata | null;
  releases: GitHubRelease[];
  selectedVersion: string;
  resultMessage: string;
  resultOk: boolean;
};

export const initialPackageUpgradeState: PackageUpgradeState = {
  selectedPkg: null,
  newerVersions: [],
  metadata: null,
  releases: [],
  selectedVersion: '',
  resultMessage: '',
  resultOk: true,
};
