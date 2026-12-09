import { useDebouncer } from '@tanstack/react-pacer/debouncer';
import { COUNCIL_STALE } from '@visor/shared/agents/council';
import type { CouncilProposal, EditCouncil } from '@visor/shared/agents/council';
import { errorText } from '@visor/ui/api';
import { useState } from 'react';

import { isStale } from '~/web/data/snapshots';

import { useSaveCouncil, useStartCouncil } from './council-api';
import { editProblem } from './lineup';

// The proposal a draft was made from, so one the agent or another tab replaces leaves it behind.
const signature = ({ id, request, lineup }: EditCouncil) => JSON.stringify({ id, request, lineup });

type Draft = { edit: EditCouncil; basis: string };

const failureText = (failure: unknown) => (isStale(failure) ? COUNCIL_STALE : errorText(failure));

/**
 * The request and lineup the owner is changing, saved a moment after they stop and before Start.
 * Until they change something, and once the proposal changes elsewhere, the card shows the
 * server's.
 */
export const useCouncilDraft = (key: string, proposal: CouncilProposal) => {
  const [draft, setDraft] = useState<Draft>();
  const save = useSaveCouncil(key);
  const start = useStartCouncil(key);
  const basis = signature(proposal);
  const own = draft?.basis === basis ? draft.edit : undefined;
  const edit = own ?? { id: proposal.id, request: proposal.request, lineup: proposal.lineup };
  const problem = own && editProblem(own);

  const send = async (next: EditCouncil) => {
    const { proposal: saved } = await save.mutateAsync(next);

    // The server keeps the text trimmed, so the card goes on showing what the owner typed, now
    // over the saved proposal.
    setDraft((current) => current && saved && { edit: current.edit, basis: signature(saved) });

    return saved;
  };

  const debouncer = useDebouncer((next: EditCouncil) => void send(next).catch(() => {}), {
    wait: 700,
  });

  const change = (next: Omit<EditCouncil, 'id'>) => {
    const changed = { ...next, id: edit.id };

    setDraft({ edit: changed, basis });
    save.reset();
    start.reset();

    if (editProblem(changed)) debouncer.cancel();
    else debouncer.maybeExecute(changed);
  };

  // An edit still waiting goes first, then Start sends what the owner sees, under the id it saved.
  const begin = async () => {
    debouncer.cancel();

    let id = edit.id;

    try {
      if (own) id = (await send(own))?.id ?? id;
    } catch {
      return;
    }

    start.mutate({ ...edit, id }, { onSettled: () => setDraft(undefined) });
  };

  const failure = save.error ?? start.error;

  return {
    edit,
    change,
    begin,
    starting: start.isPending,
    problem: problem ?? (failure ? failureText(failure) : undefined),
    invalid: Boolean(problem),
  };
};
