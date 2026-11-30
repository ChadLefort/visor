import { useApp } from '@visor/cli-shared/app/context';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { freshWorkspace } from '@visor/cli-shared/features/env-tools/fresh';
import type { FreshProgress } from '@visor/cli-shared/features/env-tools/fresh';
import { icons } from '@visor/cli-shared/theme/icons';
import {
  FreshStartConfirm,
  FreshStartResult,
} from '@visor/cli-shared/views/env-tools/FreshStartContentViews';
import { useFreshStartKeyboard } from '@visor/cli-shared/views/env-tools/useFreshStartKeyboard';
import { useEffect, useRef, useState } from 'react';

type Step = 'confirm' | FreshProgress['step'] | 'result';

type FreshStartProps = {
  onBack: () => void;
};

const LABELS = {
  locking: 'Checking for running profiles...',
  'resetting-nx': 'Resetting nx cache...',
  cleaning: 'Cleaning workspace artifacts...',
  installing: 'Installing node modules...',
};

export const FreshStart = ({ onBack }: FreshStartProps) => {
  const { definition } = useApp();
  const [step, setStep] = useState<Step>('confirm');
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState('');
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);
  useFreshStartKeyboard(step === 'result', onBack);

  const startFresh = () => {
    if (controllerRef.current) return;

    const controller = new AbortController();
    const cwd = process.cwd();

    controllerRef.current = controller;
    setStep('locking');

    void (async () => {
      try {
        const maintenance = await definition.maintenance?.(cwd);

        controller.signal.throwIfAborted();

        const result = await freshWorkspace(cwd, {
          maintenance,
          signal: controller.signal,
          onProgress: ({ step: nextStep, log }) => {
            if (controller.signal.aborted) return;

            setStep(nextStep);

            if (log) setLogs((current) => [...current, log]);
          },
        });

        if (controller.signal.aborted) return;

        setError(result.ok ? '' : result.error);
        setStep('result');
      } catch (error) {
        if (controller.signal.aborted) return;

        setError(error instanceof Error ? error.message : String(error));
        setStep('result');
      }
    })();
  };

  if (step === 'confirm') {
    return <FreshStartConfirm onConfirm={startFresh} onCancel={onBack} />;
  }

  if (step === 'result') {
    return <FreshStartResult logs={logs} error={error} />;
  }

  return <PaneLoader label={`${icons.package} ${LABELS[step]}`} />;
};
