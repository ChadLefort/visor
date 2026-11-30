import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { SuccessMessage } from '@visor/cli-shared/components/SuccessMessage';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';

import type { PackageUpgradeState } from './types';

const TerminalState = ({
  message,
  ok,
  onBack,
}: {
  message: string;
  ok: boolean;
  onBack: () => void;
}) => {
  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    onBack();
  });

  return (
    <box flexDirection="column" gap={1}>
      {ok ? <SuccessMessage message={message} /> : <ErrorMessage message={message} />}
      <KeyHint hints={[{ key: 'any key', label: 'Back' }]} />
    </box>
  );
};

export const PackageUpgradeLoadingDetail = ({ packageName }: { packageName?: string }) => (
  <PaneLoader label={`Fetching details for ${packageName}...`} />
);

export const PackageUpgradeResult = ({
  state,
  onBack,
}: {
  state: PackageUpgradeState;
  onBack: () => void;
}) => <TerminalState message={state.resultMessage} ok={state.resultOk} onBack={onBack} />;

export const PackageUpgradeUpToDate = ({
  packageName,
  currentVersion,
  onBack,
}: {
  packageName: string;
  currentVersion: string;
  onBack: () => void;
}) => (
  <TerminalState
    message={`${packageName}@${currentVersion} is already up to date`}
    ok={true}
    onBack={onBack}
  />
);
