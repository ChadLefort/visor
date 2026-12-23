import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import type { Mutation } from '@tanstack/react-query';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { resultData } from '@visor/cli-shared/result';
import type { Result } from '@visor/cli-shared/result';
import { createStore, useStore } from 'zustand';
import type { StoreApi } from 'zustand';

const JOB_KEY = ['tools-job'];

type Progress = { doing: string; lines: readonly string[] };

export type Job = Partial<Progress> & Pick<Progress, 'lines'> & { label: string; error?: string };

type Report = (doing: string, line?: string) => void;

type Work = { label: string; work: (report: Report) => Promise<Result> };

type Started = Work & { progress: StoreApi<Progress> };

const progressFrom = (doing: string) => createStore<Progress>(() => ({ doing, lines: [] }));

const NOTHING = progressFrom('');

export const useJob = (): Job | undefined => {
  const latest = useMutationState({
    filters: { mutationKey: JOB_KEY },
    select: ({ state }: Mutation<undefined, Error, Started>) => state,
  }).at(-1);

  const { doing, lines } = useStore(latest?.variables?.progress ?? NOTHING);

  if (!latest?.variables) return undefined;

  const { status, variables, error } = latest;

  return {
    label: variables.label,
    doing: status === 'pending' ? doing : undefined,
    lines,
    error: error ? errorMessage(error) : undefined,
  };
};

export const useStartJob = () => {
  const jobs = useQueryClient().getMutationCache();
  const { toast } = useToast();

  const { mutate } = useMutation({
    mutationKey: JOB_KEY,
    gcTime: Infinity,
    mutationFn: async ({ work, progress }: Started) =>
      resultData(
        await work((doing, line) =>
          progress.setState(({ lines }) => ({ doing, lines: line ? [...lines, line] : lines })),
        ),
      ),
    onSuccess: (_done, { label }) => toast(`${label} finished`),
    onError: (_error, { label }) => toast(`${label} failed`, 'error'),
  });

  return ({ label, doing, work }: Work & { doing: string }) => {
    const running = jobs.find<undefined, Error, Started>({
      mutationKey: JOB_KEY,
      status: 'pending',
    })?.state.variables;

    if (running) return toast(`${running.label} has to finish first`, 'error');

    mutate({ label, work, progress: progressFrom(doing) });
  };
};
