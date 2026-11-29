import { useQuery } from '@tanstack/react-query';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { Spinner } from '@visor/cli-shared/components/Spinner';
import { getInstalledPackages, getOutdatedPackages } from '@visor/cli-shared/features/packages/api';

import { usePackageUpgradeController } from './controller';
import { PackageUpgradeConfirmView, PackageUpgradeDetailView } from './detail-views';
import { PackageSelectStep, PackageUpgradeVersionView } from './select-views';
import { PackageUpgradeLoadingDetail, PackageUpgradeResult } from './shared-views';
import type { PackageUpgradeState, PackageWithStatus, Step } from './types';

type PackageUpgradeProps = {
  onBack: () => void;
};

const fetchPackagesWithStatus = async (): Promise<PackageWithStatus[]> => {
  const [packages, outdated] = await Promise.all([getInstalledPackages(), getOutdatedPackages()]);

  return packages.map((pkg) => ({
    ...pkg,
    outdated: outdated[pkg.name],
  }));
};

const renderPackageSelectionListStep = ({
  packages,
  step,
  state,
  onBack,
  loadPackageDetail,
}: {
  packages: PackageWithStatus[];
  step: Step;
  state: PackageUpgradeState;
  onBack: () => void;
  loadPackageDetail: (pkg: PackageWithStatus) => Promise<void>;
}) => {
  if (step === 'select-package') {
    return (
      <PackageSelectStep
        packages={packages}
        onBack={onBack}
        onSelectPackage={(pkg) => void loadPackageDetail(pkg)}
      />
    );
  }

  if (step === 'loading-detail') {
    return <PackageUpgradeLoadingDetail packageName={state.selectedPkg?.name} />;
  }
};

const renderPackageDetailStep = ({
  step,
  state,
  setStep,
  selectVersion,
}: {
  step: Step;
  state: PackageUpgradeState;
  setStep: (step: Step) => void;
  selectVersion: (version: string) => void;
}) => {
  if (step === 'package-detail') {
    return (
      <PackageUpgradeDetailView
        state={state}
        onContinue={() => setStep('select-version')}
        onBack={() => setStep('select-package')}
      />
    );
  }

  if (step === 'select-version') {
    return (
      <PackageUpgradeVersionView
        state={state}
        onBack={() => setStep('package-detail')}
        onSelectVersion={selectVersion}
      />
    );
  }
};

const renderPackageUpgradeFinalStep = ({
  step,
  state,
  onBack,
  setStep,
  runUpgrade,
}: {
  step: Step;
  state: PackageUpgradeState;
  onBack: () => void;
  setStep: (step: Step) => void;
  runUpgrade: () => Promise<void>;
}) => {
  if (step === 'confirm') {
    return (
      <PackageUpgradeConfirmView
        state={state}
        onCancel={() => setStep('select-version')}
        onConfirm={() => void runUpgrade()}
      />
    );
  }

  if (step === 'running') {
    return <Spinner label={`Installing ${state.selectedPkg?.name}@${state.selectedVersion}...`} />;
  }

  return <PackageUpgradeResult state={state} onBack={onBack} />;
};

const PackageUpgradeContent = ({
  packages,
  step,
  state,
  onBack,
  setStep,
  loadPackageDetail,
  runUpgrade,
  selectVersion,
}: {
  packages: PackageWithStatus[];
  step: Step;
  state: PackageUpgradeState;
  onBack: () => void;
  setStep: (step: Step) => void;
  loadPackageDetail: (pkg: PackageWithStatus) => Promise<void>;
  runUpgrade: () => Promise<void>;
  selectVersion: (version: string) => void;
}) => {
  const selectionListStep = renderPackageSelectionListStep({
    packages,
    step,
    state,
    onBack,
    loadPackageDetail,
  });

  if (selectionListStep) return selectionListStep;

  const detailStep = renderPackageDetailStep({ step, state, setStep, selectVersion });

  if (detailStep) return detailStep;

  return renderPackageUpgradeFinalStep({
    step,
    state,
    onBack,
    setStep,
    runUpgrade,
  });
};

export const PackageUpgrade = ({ onBack }: PackageUpgradeProps) => {
  const {
    data: packages,
    isFetching: loading,
    error,
  } = useQuery({ queryKey: ['package-updates'], queryFn: fetchPackagesWithStatus });

  const { step, state, setStep, loadPackageDetail, runUpgrade, selectVersion } =
    usePackageUpgradeController();

  if (loading) return <PaneLoader label="Checking for package updates..." />;

  if (error) {
    return <ErrorMessage message={`Failed to load packages: ${error.message}`} onBack={onBack} />;
  }

  if (!packages) return <ErrorMessage message="No packages found" onBack={onBack} />;

  return (
    <PackageUpgradeContent
      packages={packages}
      step={step}
      state={state}
      onBack={onBack}
      setStep={setStep}
      loadPackageDetail={loadPackageDetail}
      runUpgrade={runUpgrade}
      selectVersion={selectVersion}
    />
  );
};
