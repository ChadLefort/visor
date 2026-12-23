import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';
import type { Mutation, MutationState } from '@tanstack/react-query';
import { useToast } from '@visor/cli-shared/components/Toast';
import { WORKTREES_KEY } from '@visor/cli-shared/features/worktrees/queries';
import { splitFailure } from '@visor/cli-shared/features/worktrees/runs';
import type { Failure } from '@visor/cli-shared/features/worktrees/runs';
import type { OnStep } from '@visor/cli-shared/managed/vms/vm-workspace';
import type { VmSetupStep } from '@visor/shared/vms/vm-protocol';
import { create } from 'zustand';

const RUN_KEY = ['worktree-runs'];

type Ended = { done: string; notes?: readonly string[]; stopped?: readonly string[] };

type Work = {
  id: string;
  doing: string;
  act: (onStep: OnStep) => Promise<Ended>;
  next?: () => void;
  again?: boolean;
};

const useSteps = create<Record<string, VmSetupStep | undefined>>()(() => ({}));

export type Run = {
  work: Work;
  since: number;
  doing?: string;
  step?: VmSetupStep;
  failure?: Failure;
  notes?: readonly string[];
  stopped?: readonly string[];
  dismiss: () => void;
};

const outcomeOf = ({ status, variables, data, error }: MutationState<Ended, Error, Work>) => ({
  doing: status === 'pending' ? variables?.doing : undefined,
  failure: error ? splitFailure(error) : undefined,
  notes: data?.notes,
});

export const useRuns = () => {
  const cache = useQueryClient().getMutationCache();
  const steps = useSteps();

  const all = useMutationState({
    filters: { mutationKey: RUN_KEY },
    select: (mutation: Mutation<Ended, Error, Work>) => ({ mutation, state: mutation.state }),
  });

  const runs: Record<string, Run | undefined> = {};

  for (const { mutation, state } of all) {
    const work = state.variables;

    if (!work) continue;

    const before = runs[work.id];

    runs[work.id] = {
      work,
      since: state.submittedAt,
      ...outcomeOf(state),
      step: state.status === 'pending' ? steps[work.id] : undefined,
      stopped: state.data?.stopped ?? before?.stopped,
      dismiss: () => {
        before?.dismiss();
        cache.remove(mutation);
      },
    };
  }

  return runs;
};

export const usePerform = () => {
  const queries = useQueryClient();
  const { toast } = useToast();
  const reread = () => queries.invalidateQueries({ queryKey: WORKTREES_KEY });

  return useMutation({
    mutationKey: RUN_KEY,
    gcTime: Infinity,
    mutationFn: ({ id, act }: Work) => {
      const setStep = (step?: VmSetupStep) => useSteps.setState({ [id]: step });

      setStep();

      return act(setStep);
    },
    onSuccess: async ({ done }, { next }) => {
      await reread();
      toast(done);
      next?.();
    },
    onError: async (error) => {
      await reread();
      toast(splitFailure(error).message, 'error');
    },
  }).mutate;
};

export const useAgain = () => {
  const perform = usePerform();

  return ({ work, dismiss }: Run) => {
    dismiss();
    perform(work);
  };
};
