import { useMutation } from '@tanstack/react-query';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { useState } from 'react';

type Draft<Edit> = { edit: Edit; known: readonly string[] };

type ProposalDraftOptions<Edit> = {
  id: string;
  proposed: Edit;
  signature: (edit: Edit) => string;
  problemOf: (edit: Edit) => string | undefined;
  save: (edit: Edit) => Promise<unknown>;
  start: (edit: Edit) => Promise<unknown>;
};

export const useProposalDraft = <Edit extends object>({
  id,
  proposed,
  signature,
  problemOf,
  save,
  start,
}: ProposalDraftOptions<Edit>) => {
  const { toast } = useToast();
  const [draft, setDraft] = useState<Draft<Edit>>();
  const basis = signature(proposed);
  const settled = draft && signature(draft.edit) === basis;
  const own = !settled && draft?.known.includes(basis) ? draft : undefined;
  const edit = own?.edit ?? proposed;

  if (settled) setDraft(undefined);

  const onError = (error: Error) => toast(errorMessage(error), 'error');

  const saving = useMutation({ mutationFn: save, scope: { id }, onError });
  const starting = useMutation({ mutationFn: start, scope: { id }, onError });

  const change = (next: Edit) => {
    const problem = problemOf(next);

    if (problem) {
      toast(problem, 'error');

      return false;
    }

    setDraft({ edit: next, known: [...(own?.known ?? []), basis, signature(next)] });
    saving.mutate(next);

    return true;
  };

  const begin = () => {
    if (!starting.isPending) starting.mutate(edit);
  };

  const problem = own && saving.error ? `Not saved. ${errorMessage(saving.error)}` : undefined;

  return { edit, change, begin, problem };
};
