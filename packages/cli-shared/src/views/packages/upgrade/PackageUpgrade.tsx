import { useQuery } from '@tanstack/react-query';
import { Confirm } from '@visor/cli-shared/components/Confirm';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { SuccessMessage } from '@visor/cli-shared/components/SuccessMessage';
import { Summary } from '@visor/cli-shared/components/Summary';
import {
  getGitHubReleases,
  getInstalledPackages,
  getNewerVersions,
  getOutdatedPackages,
  getPackageMetadata,
  upgradePackage,
} from '@visor/cli-shared/features/packages/api';
import type { GitHubRelease, PackageMetadata } from '@visor/cli-shared/features/packages/api';
import { usePatchState } from '@visor/cli-shared/hooks/usePatchState';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';

import { ReleaseViewer } from '../ReleaseViewer';
import { PackageSelect, VersionSelect } from './select-views';
import type { PackageWithStatus } from './select-views';

type Step =
  | 'select-package'
  | 'loading-detail'
  | 'package-detail'
  | 'select-version'
  | 'confirm'
  | 'running'
  | 'result';

type State = {
  step: Step;
  pkg: PackageWithStatus | null;
  detail: { metadata: PackageMetadata; releases: GitHubRelease[]; newerVersions: string[] } | null;
  version: string;
  result: { ok: boolean; message: string };
};

const initialState: State = {
  step: 'select-package',
  pkg: null,
  detail: null,
  version: '',
  result: { ok: true, message: '' },
};

const fetchPackagesWithStatus = async (): Promise<PackageWithStatus[]> => {
  const packages = getInstalledPackages();
  const outdated = await getOutdatedPackages();

  return packages.map((pkg) => ({ ...pkg, outdated: outdated[pkg.name] }));
};

const Finished = ({
  message,
  ok,
  onBack,
}: {
  message: string;
  ok: boolean;
  onBack: () => void;
}) => {
  useViewKeyboard((event) => {
    if (event.eventType === 'press') onBack();
  });

  return (
    <box flexDirection="column" gap={1}>
      {ok ? <SuccessMessage message={message} /> : <ErrorMessage message={message} />}
      <KeyHint hints={[{ key: 'any key', label: 'Back' }]} />
    </box>
  );
};

const usePackageUpgrade = () => {
  const [state, update] = usePatchState(initialState);

  const loadDetail = async (pkg: PackageWithStatus) => {
    update({ pkg, detail: null, step: 'loading-detail' });

    const newerVersions = getNewerVersions(pkg.name, pkg.current);
    const metadata = await getPackageMetadata(pkg.name);
    const releases = metadata.githubRepo ? await getGitHubReleases(metadata.githubRepo) : [];

    update({
      detail: { metadata, releases, newerVersions: await newerVersions },
      step: 'package-detail',
    });
  };

  const upgrade = async (pkg: PackageWithStatus, version: string) => {
    update({ step: 'running' });

    const { ok, output } = await upgradePackage(pkg.name, version, pkg.type === 'devDep');

    update({
      step: 'result',
      result: {
        ok,
        message: ok ? `${pkg.name} upgraded to ${version}` : `Upgrade failed: ${output}`,
      },
    });
  };

  return { state, update, loadDetail, upgrade };
};

const PACKAGE_UPDATES_KEY = ['package-updates'] as const;

export const PackageUpgrade = ({ onBack }: { onBack: () => void }) => {
  const {
    data: packages,
    isFetching: loading,
    error,
  } = useQuery({ queryKey: PACKAGE_UPDATES_KEY, queryFn: fetchPackagesWithStatus });

  const { state, update, loadDetail, upgrade } = usePackageUpgrade();
  const { pkg, detail, version } = state;

  if (loading) return <PaneLoader label="Checking for package updates..." />;

  if (error) {
    return <ErrorMessage message={`Failed to load packages: ${error.message}`} onBack={onBack} />;
  }

  if (!packages) return <ErrorMessage message="No packages found" onBack={onBack} />;

  if (state.step === 'select-package' || !pkg) {
    return (
      <PackageSelect
        packages={packages}
        onBack={onBack}
        onSelect={(selected) => void loadDetail(selected)}
      />
    );
  }

  if (state.step === 'loading-detail' || !detail) {
    return <PaneLoader label={`Fetching details for ${pkg.name}...`} />;
  }

  switch (state.step) {
    case 'package-detail':
      return (
        <ReleaseViewer
          packageName={pkg.name}
          currentVersion={pkg.current}
          metadata={detail.metadata}
          releases={detail.releases}
          onContinue={() => update({ step: 'select-version' })}
          onBack={() => update({ step: 'select-package' })}
        />
      );
    case 'select-version':
      if (detail.newerVersions.length === 0) {
        return (
          <Finished
            message={`${pkg.name}@${pkg.current} is already up to date`}
            ok={true}
            onBack={() => update({ step: 'package-detail' })}
          />
        );
      }

      return (
        <VersionSelect
          pkg={pkg}
          versions={detail.newerVersions}
          onBack={() => update({ step: 'package-detail' })}
          onSelect={(selected) => update({ version: selected, step: 'confirm' })}
        />
      );
    case 'confirm':
      return (
        <box flexDirection="column" gap={1}>
          <Summary
            items={[
              { label: 'Package', value: pkg.name },
              { label: 'Current', value: pkg.current },
              { label: 'Upgrade to', value: version },
              { label: 'Type', value: pkg.type === 'devDep' ? 'devDependency' : 'dependency' },
            ]}
          />
          <Confirm
            message="Proceed with upgrade?"
            onConfirm={() => void upgrade(pkg, version)}
            onCancel={() => update({ step: 'select-version' })}
          />
        </box>
      );
    case 'running':
      return <PaneLoader label={`Installing ${pkg.name}@${version}...`} />;
    case 'result':
      return <Finished message={state.result.message} ok={state.result.ok} onBack={onBack} />;
  }
};
