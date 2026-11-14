import { FuzzySelect } from '@visor/cli-shared/components/FuzzySelect';
import { Header } from '@visor/cli-shared/components/Header';
import { SuccessMessage } from '@visor/cli-shared/components/SuccessMessage';

import { PackageUpgradeUpToDate } from './shared-views';
import type { PackageUpgradeState } from './types';
import { getVersionItems } from './version-items';

export const PackageUpgradeVersionView = ({
  state,
  onBack,
  onSelectVersion,
}: {
  state: PackageUpgradeState;
  onBack: () => void;
  onSelectVersion: (version: string) => void;
}) => {
  if (!state.selectedPkg) return null;

  if (state.newerVersions.length === 0) {
    return (
      <PackageUpgradeUpToDate
        packageName={state.selectedPkg.name}
        currentVersion={state.selectedPkg.current}
        onBack={onBack}
      />
    );
  }

  const items = getVersionItems(state.selectedPkg.current, state.newerVersions);

  return (
    <box flexDirection="column" gap={1} flexGrow={1}>
      <SuccessMessage
        message={`Selected: ${state.selectedPkg.name}@${state.selectedPkg.current}`}
      />
      <Header icon={null} title="Select target version:" />
      <FuzzySelect
        onBack={onBack}
        items={items}
        onSelect={(value) => {
          onSelectVersion(value);
        }}
      />
    </box>
  );
};
