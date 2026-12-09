import { useQuery } from '@tanstack/react-query';
import { useAppConfig } from '@visor/cli-shared/app/context';
import { ErrorMessage } from '@visor/cli-shared/components/ErrorMessage';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { getRunningProcesses } from '@visor/cli-shared/process/process';

import {
  KillProcessesConfirm,
  KillProcessesResult,
  KillProcessesSelectStep,
} from './KillProcessesViews';
import { useBackKeyboard } from './useBackKeyboard';
import { useKillProcessesController } from './useKillProcessesController';

type KillProcessesProps = {
  onBack: () => void;
};

export const KillProcesses = ({ onBack }: KillProcessesProps) => {
  const matchers = useAppConfig().process_matchers;

  const {
    data: processes = [],
    isFetching: loading,
    error,
  } = useQuery({
    queryKey: ['running-processes', matchers],
    queryFn: () => getRunningProcesses(matchers),
  });

  const { step, selectedPid, result, selectPid, confirmKill } = useKillProcessesController();
  const noProcesses = !loading && processes.length === 0;

  useBackKeyboard(step === 'result' || noProcesses || Boolean(error), onBack);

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

  if (step === 'killing') return <PaneLoader label={`Killing process ${selectedPid}...`} />;

  return <KillProcessesResult selectedPid={selectedPid} result={result} />;
};
