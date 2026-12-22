import type { SplitLine } from '@visor/shared/workflow/orchestration';
import { linesProblem } from '@visor/shared/workflow/split-lines';

import { useProposalDraft } from '~/web/data/useProposalDraft';

import { useSaveSplit, useStartSplit } from './split-api';

export const useSplitDraft = (key: string, proposed: SplitLine[]) =>
  useProposalDraft({
    proposed,
    signature: (lines) => JSON.stringify(lines),
    problemOf: linesProblem,
    save: useSaveSplit(key),
    savedOf: ({ split }) => split?.proposal?.lines,
    start: useStartSplit(key),
  });
