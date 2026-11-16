import { useDebouncer } from '@tanstack/react-pacer/debouncer';
import type { SplitLine } from '@visor/shared/orchestration';
import { errorText } from '@visor/ui/api';
import { useState } from 'react';

import { useSaveSplit, useStartSplit } from './split-api';
import { linesProblem } from './split-lines';

/**
 * The lines the owner is changing, saved a moment after they stop and before Start. Until they
 * change something, and again once a change is saved, the card shows the server's lines, so a new
 * proposal from the agent shows at once.
 */
export const useSplitDraft = (key: string, proposed: SplitLine[]) => {
  const [draft, setDraft] = useState<SplitLine[]>();
  const save = useSaveSplit(key);
  const start = useStartSplit(key);
  const lines = draft ?? proposed;
  const problem = draft && linesProblem(draft);

  const send = (next: SplitLine[]) =>
    save
      .mutateAsync(next)
      .then(() => setDraft((current) => (current === next ? undefined : current)));

  const debouncer = useDebouncer((next: SplitLine[]) => void send(next).catch(() => {}), {
    wait: 700,
  });

  const change = (next: SplitLine[]) => {
    setDraft(next);
    save.reset();

    if (linesProblem(next)) debouncer.cancel();
    else debouncer.maybeExecute(next);
  };

  // An edit still waiting goes first; Start waits for it, and stays put if it's refused.
  const begin = async () => {
    debouncer.cancel();

    try {
      if (draft) await send(draft);
    } catch {
      return;
    }

    start.mutate();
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
