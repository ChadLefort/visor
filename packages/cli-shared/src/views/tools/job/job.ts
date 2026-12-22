import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { resultData } from '@visor/cli-shared/result';
import type { Result } from '@visor/cli-shared/result';
import { create } from 'zustand';

export type Job = { label: string; doing?: string; lines: readonly string[]; error?: string };

type Report = (doing: string, line?: string) => void;

type NewJob = { label: string; doing: string; work: (report: Report) => Promise<Result> };

const useJobStore = create<{ job?: Job }>()(() => ({}));

export const useJob = () => useJobStore((state) => state.job);

const change = (changes: Partial<Job>) =>
  useJobStore.setState(({ job }) => (job ? { job: { ...job, ...changes } } : {}));

const report: Report = (doing, line) => {
  const { job } = useJobStore.getState();

  change({ doing, ...(job && line && { lines: [...job.lines, line] }) });
};

export const useStartJob = () => {
  const { toast } = useToast();

  return async ({ label, doing, work }: NewJob) => {
    const running = useJobStore.getState().job;

    if (running?.doing) return toast(`${running.label} has to finish first`, 'error');

    useJobStore.setState({ job: { label, doing, lines: [] } });

    try {
      resultData(await work(report));
      change({ doing: undefined });
      toast(`${label} finished`);
    } catch (error) {
      change({ doing: undefined, error: errorMessage(error) });
      toast(`${label} failed`, 'error');
    }
  };
};
