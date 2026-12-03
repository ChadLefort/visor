import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CodeSearch } from '@visor/shared/code/code';
import { errorText } from '@visor/ui/api';
import { useState } from 'react';

import { draftKey, isDraftDirty, useDirtyDrafts } from '../file-editor/drafts';
import { codeFileOptions, codeKeys, codeTreeOptions, replaceInCodeFiles } from '../queries';
import { noteOwnWrite } from '../review/baselines';
import type { GrepMode } from './FinderParts';
import type { GrepChoices } from './GrepFilters';
import { applyReplace, outcomeText, undoReplace } from './replace-apply';
import type { ReplaceAccess, ReplaceOutcome } from './replace-apply';
import { countMatches, pickedFiles, replaceRows, toggledExclusions } from './replace-plan';
import type { FilePick } from './replace-plan';

type ReplaceOptions = {
  folder?: string;
  query: string;
  mode: GrepMode;
  filters: GrepChoices;
  search?: CodeSearch;
  searching: boolean;
};

const NONE: ReadonlySet<string> = new Set();

const useAccess = (directory: string): ReplaceAccess => {
  const client = useQueryClient();

  return {
    read: (path) => client.query({ ...codeFileOptions(directory, path), staleTime: 0 }),
    isDirty: (path) => isDraftDirty(draftKey(directory, path)),
    write: (files) => replaceInCodeFiles(directory, files),
    // As a save does, which is how an open tab with no edits takes the new text, as Visor's own.
    saved: (file) => {
      const { queryKey } = codeFileOptions(directory, file.path);

      noteOwnWrite(draftKey(directory, file.path), file);
      void client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, file);
    },
  };
};

type Shown = { text: string; undo?: ReplaceOutcome['undo'] };

const useReplaceRun = (directory: string) => {
  const client = useQueryClient();
  const access = useAccess(directory);
  const [shown, setShown] = useState<Shown>();

  const refresh = () => {
    void client.invalidateQueries({ queryKey: codeKeys.searches(directory) });
    void client.invalidateQueries({ queryKey: codeTreeOptions(directory).queryKey });
  };

  const apply = useMutation({
    mutationFn: (picks: readonly FilePick[]) => applyReplace(picks, access),
    onSuccess: (outcome) => {
      const undo = outcome.undo.length ? outcome.undo : undefined;

      setShown({ text: outcomeText('Replaced', outcome), undo });
    },
    onError: (failure) => setShown({ text: errorText(failure) }),
    onSettled: refresh,
  });

  const undo = useMutation({
    mutationFn: (files: NonNullable<Shown['undo']>) => undoReplace(files, access),
    onSuccess: (outcome) => setShown({ text: outcomeText('Undid', outcome) }),
    onError: (failure) => setShown((now) => now && { ...now, text: errorText(failure) }),
    onSettled: refresh,
  });

  return {
    shown,
    clearShown: () => setShown(undefined),
    apply: apply.mutate,
    pending: apply.isPending || undo.isPending,
    undoLast: () => {
      if (shown?.undo && !undo.isPending) undo.mutate(shown.undo);
    },
  };
};

type PlanOptions = Omit<ReplaceOptions, 'searching'> & { replacement: string };

const useReplacePlan = ({
  folder: directory,
  query,
  mode,
  filters,
  search,
  replacement,
}: PlanOptions) => {
  const [excluded, setExcluded] = useState(NONE);
  const dirty = useDirtyDrafts();
  const lines = search?.mode === 'grep' ? search.lines : [];
  const plainOrRegex = mode === 'fuzzy' ? 'plain' : mode;
  const rows = replaceRows(lines, { mode: plainOrRegex, query, replacement, ...filters });
  const isDirty = (path: string) => dirty.has(draftKey(directory ?? '', path));
  const chosen = pickedFiles(rows, excluded);

  return {
    rows,
    excluded,
    clearExcluded: () => setExcluded(NONE),
    isDirty,
    chosen,
    // One with unsaved edits stays chosen, so applying can name it as left out.
    picks: chosen.filter(({ path }) => !isDirty(path)),
    total: rows.filter((row) => row.kind === 'match').length,
    toggle: (id: string) => {
      const row = rows.find((item) => item.id === id);

      if (row) setExcluded(toggledExclusions(excluded, row));
    },
  };
};

export const useReplace = (options: ReplaceOptions) => {
  const { folder: directory, query, mode, filters, search, searching } = options;
  const [replacement, setReplacement] = useState('');
  const [confirming, setConfirming] = useState(false);
  const plan = useReplacePlan({ folder: directory, query, mode, filters, search, replacement });
  const run = useReplaceRun(directory ?? '');
  const scope = JSON.stringify([directory, query, mode, filters, replacement]);
  const [seen, setSeen] = useState(scope);

  if (seen !== scope) {
    setSeen(scope);
    plan.clearExcluded();
    run.clearShown();
  }

  const matches = countMatches(plan.picks);
  const invalid = search?.mode === 'grep' && Boolean(search.error);
  // Old rows stay up while new ones load, and Replace mustn't go ahead on those.
  const ready = matches > 0 && !searching && !invalid && !run.pending;

  const go = () => {
    setConfirming(false);
    run.apply(plan.chosen);
  };

  return {
    ...plan,
    ...run,
    replacement,
    setReplacement,
    matches,
    ready,
    stoppedEarly: search?.mode === 'grep' && Boolean(search.stoppedEarly),
    confirming,
    setConfirming,
    go,
    request: () => {
      if (!ready) return;

      if (plan.picks.length > 1) setConfirming(true);
      else go();
    },
  };
};

export type Replace = ReturnType<typeof useReplace>;
