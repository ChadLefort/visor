import { Confirm } from '@visor/cli-shared/components/Confirm';
import { Summary } from '@visor/cli-shared/components/Summary';

import { ReleaseViewer } from '../ReleaseViewer';
import type { PackageUpgradeState } from './types';

export const PackageUpgradeDetailView = ({
  state,
  onContinue,
  onBack,
}: {
  state: PackageUpgradeState;
  onContinue: () => void;
  onBack: () => void;
}) => {
  if (!state.selectedPkg || !state.metadata) return null;

  return (
    <ReleaseViewer
      packageName={state.selectedPkg.name}
      currentVersion={state.selectedPkg.current}
      metadata={state.metadata}
      releases={state.releases}
      onContinue={onContinue}
      onBack={onBack}
    />
  );
};

export const PackageUpgradeConfirmView = ({
  state,
  onCancel,
  onConfirm,
}: {
  state: PackageUpgradeState;
  onCancel: () => void;
  onConfirm: () => void;
}) => {
  if (!state.selectedPkg) return null;

  return (
    <box flexDirection="column" gap={1}>
      <Summary
        items={[
          { label: 'Package', value: state.selectedPkg.name },
          { label: 'Current', value: state.selectedPkg.current },
          { label: 'Upgrade to', value: state.selectedVersion },
          {
            label: 'Type',
            value: state.selectedPkg.type === 'devDep' ? 'devDependency' : 'dependency',
          },
        ]}
      />
      <Confirm message="Proceed with upgrade?" onConfirm={onConfirm} onCancel={onCancel} />
    </box>
  );
};
