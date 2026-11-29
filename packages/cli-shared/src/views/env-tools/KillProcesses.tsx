import { useQuery } from '@tanstack/react-query';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { Spinner } from '@visor/cli-shared/components/Spinner';
import { getRunningProcesses } from '@visor/cli-shared/utils/process';

import {
  KillProcessesConfirm,
  KillProcessesResult,
  KillProcessesSelectStep,
} from './KillProcessesViews';
import { useKillProcessesController } from './useKillProcessesController';
import { useKillProcessesKeyboard } from './useKillProcessesKeyboard';

type KillProcessesProps = {
  onBack: () => void;
};

// Compact TUI step rendering is more readable than another wrapper component.
// fallow-ignore-next-line complexity
export const KillProcesses = ({ onBack }: KillProcessesProps) => {
  const {
    data: processes = [],
    isFetching: loading,
    error,
  } = useQuery({ queryKey: ['running-processes'], queryFn: () => getRunningProcesses() });

  const { step, selectedPid, result, selectPid, confirmKill } = useKillProcessesController();
  const noProcesses = !loading && processes.length === 0;

  useKillProcessesKeyboard(step === 'result' || noProcesses || Boolean(error), onBack);

  if (loading) return <PaneLoader label="Scanning for processes..." />;

  if (error) {
    return (
      <ErrorMessage message={error.message} hint="Check that lsof is installed and accessible" />
    );
  }

  if (step === 'select') {
    return <KillProcessesSelectStep processes={processes} onBack={onBack} onSelect={selectPid} />;
  }

  if (step === 'confirm') {
    return (
      <KillProcessesConfirm
        selectedPid={selectedPid}
        onConfirm={() => void confirmKill()}
        onCancel={onBack}
      />
    );
  }

  if (step === 'killing') return <Spinner label={`Killing process ${selectedPid}...`} />;

  return <KillProcessesResult selectedPid={selectedPid} result={result} />;
};
