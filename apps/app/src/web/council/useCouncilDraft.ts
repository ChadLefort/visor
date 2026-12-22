import type { CouncilProposal, EditCouncil } from '@visor/shared/agents/council';
import { editProblem } from '@visor/shared/agents/council-lineup';

import { useProposalDraft } from '~/web/data/useProposalDraft';

import { useSaveCouncil, useStartCouncil } from './council-api';

const signature = ({ id, request, lineup }: EditCouncil) => JSON.stringify({ id, request, lineup });

export const useCouncilDraft = (key: string, { id, request, lineup }: CouncilProposal) =>
  useProposalDraft({
    proposed: { id, request, lineup },
    signature,
    problemOf: editProblem,
    save: useSaveCouncil(key),
    savedOf: ({ proposal }) => proposal,
    start: useStartCouncil(key),
  });
