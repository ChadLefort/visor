import { useDebouncer } from '@tanstack/react-pacer/debouncer';
import type { UseMutationResult } from '@tanstack/react-query';
import { errorText } from '@visor/ui/api';
import { useState } from 'react';

type Draft<Edit> = { edit: Edit; basis: string };

type ProposalDraft<Edit, Answer> = {
  proposed: Edit;
  // oxlint-disable-next-line visor/comments -- why drafts track their source proposal
  /** The proposal a draft was made from, so one replaced elsewhere leaves the draft behind. */
  signature: (edit: Edit) => string;
  problemOf: (edit: Edit) => string | undefined;
  save: UseMutationResult<Answer, Error, Edit>;
  savedOf: (answer: Answer) => Edit | undefined;
  start: UseMutationResult<unknown, Error, Edit>;
};

export const useProposalDraft = <Edit extends object, Answer>({
  proposed,
  signature,
  problemOf,
  save,
  savedOf,
  start,
}: ProposalDraft<Edit, Answer>) => {
  const [draft, setDraft] = useState<Draft<Edit>>();
  const basis = signature(proposed);
  const own = draft?.basis === basis ? draft.edit : undefined;
  const edit = own ?? proposed;
  const problem = own && problemOf(own);

  const send = async (next: Edit) => {
    const saved = savedOf(await save.mutateAsync(next));
    const savedBasis = saved && signature(saved);

    // oxlint-disable-next-line visor/comments -- server trims text
    // The server keeps text trimmed, so a draft the save changed goes on showing what the owner
    // typed, now over the saved proposal. One saved as it stands is done, so Start skips the save.
    setDraft((current) =>
      current && savedBasis && savedBasis !== signature(current.edit)
        ? { edit: current.edit, basis: savedBasis }
        : undefined,
    );
  };

  const debouncer = useDebouncer((next: Edit) => void send(next).catch(() => {}), {
    wait: 700,
  });

  const change = (next: Edit) => {
    setDraft({ edit: next, basis });
    save.reset();
    start.reset();

    if (problemOf(next)) debouncer.cancel();
    else debouncer.maybeExecute(next);
  };

  const begin = async () => {
    debouncer.cancel();

    try {
      if (own) await send(own);
    } catch {
      return;
    }

    start.mutate(edit, { onSettled: () => setDraft(undefined) });
  };

  const failure = save.error ?? start.error;

  return {
    edit,
    change,
    begin,
    starting: start.isPending,
    problem: problem ?? (failure ? errorText(failure) : undefined),
    invalid: Boolean(problem),
  };
};
