import {
  getGitHubReleases,
  getNewerVersions,
  getPackageMetadata,
  upgradePackage,
} from '@visor/cli-shared/features/packages/api';

import { usePackageUpgradeStore } from './store';
import type { PackageWithStatus } from './types';

export const usePackageUpgradeController = () => {
  const { step, state, setStep, setState } = usePackageUpgradeStore();

  const loadPackageDetail = async (pkg: PackageWithStatus) => {
    setState((current) => ({ ...current, selectedPkg: pkg }));
    setStep('loading-detail');

    const metadataPromise = getPackageMetadata(pkg.name);
    const versionsPromise = getNewerVersions(pkg.name, pkg.current);
    const metadata = await metadataPromise;
    const releases = metadata.githubRepo ? await getGitHubReleases(metadata.githubRepo) : [];
    const newerVersions = await versionsPromise;

    setState((current) => ({
      ...current,
      metadata,
      releases,
      newerVersions,
    }));
    setStep('package-detail');
  };

  const runUpgrade = async () => {
    if (!state.selectedPkg) return;

    setStep('running');

    const result = await upgradePackage(
      state.selectedPkg.name,
      state.selectedVersion,
      state.selectedPkg.type === 'devDep',
    );

    setState((current) => ({
      ...current,
      resultOk: result.ok,
      resultMessage: result.ok
        ? `${state.selectedPkg?.name} upgraded to ${state.selectedVersion}`
        : `Upgrade failed: ${result.output}`,
    }));
    setStep('result');
  };

  const selectVersion = (selectedVersion: string) => {
    setState((current) => ({ ...current, selectedVersion }));
    setStep('confirm');
  };

  return {
    step,
    state,
    setStep,
    loadPackageDetail,
    runUpgrade,
    selectVersion,
  };
};
