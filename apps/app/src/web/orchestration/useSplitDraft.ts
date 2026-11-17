import { useDebouncer } from '@tanstack/react-pacer/debouncer';
import type { SplitLine } from '@visor/shared/orchestration';
import { errorText } from '@visor/ui/api';
import { useState } from 'react';

import { useSaveSplit, useStartSplit } from './split-api';
import { linesProblem } from './split-lines';

// The proposal a draft was made from, so one the agent replaces leaves the draft behind.
const signature = (lines: readonly SplitLine[]) => JSON.stringify(lines);

type Draft = { lines: SplitLine[]; basis: string };

/**
 * The lines the owner is changing, saved a moment after they stop and before Start. Until they
 * change something, once a change is saved, and once the agent proposes again, the card shows the
 * server's lines.
 */
export const useSplitDraft = (key: string, proposed: SplitLine[]) => {
  const [draft, setDraft] = useState<Draft>();
  const save = useSaveSplit(key);
  const start = useStartSplit(key);
  const basis = signature(proposed);
  const own = draft?.basis === basis ? draft.lines : undefined;
  const lines = own ?? proposed;
  const problem = own && linesProblem(own);

  // Saved, the draft is the proposal; changed again meanwhile, it carries on from what was saved.
  const send = (next: SplitLine[]) =>
    save
      .mutateAsync(next)
      .then(({ split }) =>
        setDraft((current) =>
          current?.lines === next
            ? undefined
            : current && { ...current, basis: signature(split?.proposal?.lines ?? []) },
        ),
      );

  const debouncer = useDebouncer((next: SplitLine[]) => void send(next).catch(() => {}), {
    wait: 700,
  });

  const change = (next: SplitLine[]) => {
    setDraft({ lines: next, basis });
    save.reset();
    start.reset();

    if (linesProblem(next)) debouncer.cancel();
    else debouncer.maybeExecute(next);
  };

  // An edit still waiting goes first, then Start sends the lines the owner sees.
  const begin = async () => {
    debouncer.cancel();

    try {
      if (own) await send(own);
    } catch {
      return;
    }

    start.mutate(lines, { onSettled: () => setDraft(undefined) });
  };

  const failure = save.error ?? start.error;

  return {
    lines,
    change,
    begin,
    starting: start.isPending,
    problem: problem ?? (failure ? errorText(failure) : undefined),
    invalid: Boolean(problem),
  };
};
