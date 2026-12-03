import { killProcess } from '@visor/cli-shared/process/process';
import { useState } from 'react';

import type { KillProcessesStep, KillProcessResult } from './kill-processes/types';

export const useKillProcessesController = () => {
  const [step, setStep] = useState<KillProcessesStep>('select');
  const [selectedPid, setSelectedPid] = useState(0);
  const [result, setResult] = useState<KillProcessResult>(null);

  return {
    step,
    selectedPid,
    result,
    selectPid: (pid: number) => {
      setSelectedPid(pid);
      setStep('confirm');
    },
    confirmKill: async () => {
      setStep('killing');
      setResult(await killProcess(selectedPid));
      setStep('result');
    },
  };
};
