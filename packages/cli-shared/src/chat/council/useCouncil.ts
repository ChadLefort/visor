import { agentTone } from '@visor/shared/agents/agent-tones';
import { EditCouncilSchema } from '@visor/shared/agents/council';
import type { CouncilLineup, EditCouncil } from '@visor/shared/agents/council';
import { editProblem } from '@visor/shared/agents/council-lineup';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { toneRole } from '../agents/agent-look';
import { useAgentDefinitions } from '../agents/useAgentDefinitions';
import type { ConversationActions } from '../backend/actions';
import { GONE_EDITOR } from '../conversation/editor';
import type { Editor } from '../conversation/editor';
import { useProposalDraft } from '../dock/useProposalDraft';
import { changeSeat, seatsOf } from './seats';

const NO_COUNCIL: EditCouncil = {
  id: '',
  request: '',
  lineup: { mode: 'review', workers: [], reviewers: [], digest: false },
};

const signature = (edit: EditCouncil) =>
  JSON.stringify(EditCouncilSchema.safeParse(edit).data ?? edit);

export const useCouncil = (
  { ticket, council }: ConversationSnapshot,
  actions: ConversationActions,
) => {
  const proposal = council?.proposal;

  const { edit, change, begin, problem } = useProposalDraft({
    id: `council-${ticket.key}`,
    proposed: proposal
      ? { id: proposal.id, request: proposal.request, lineup: proposal.lineup }
      : NO_COUNCIL,
    signature,
    problemOf: editProblem,
    save: actions.saveCouncil,
    start: actions.startCouncil,
  });

  const seats = seatsOf(edit.lineup);
  const definitions = useAgentDefinitions(ticket.key, council !== undefined);
  const setLineup = (lineup: CouncilLineup) => change({ ...edit, lineup });

  const editor = (what: 'request' | 'focus', id?: string): Editor => {
    if (!proposal) return GONE_EDITOR;

    if (what === 'request') {
      return {
        label: 'Request',
        tip: 'What every worker is asked to do.',
        placeholder: 'What the council works on...',
        save: (request) => change({ ...edit, request }),
      };
    }

    const seat = seats.find(({ slot }) => slot.id === id);

    if (!seat) return GONE_EDITOR;

    return {
      label: `Focus for ${seat.title}`,
      tip: 'Save it empty for the whole request.',
      placeholder: 'What this one pays most attention to...',
      blank: true,
      save: (focus) => setLineup(changeSeat(edit.lineup, seat, { focus })),
    };
  };

  return {
    proposal,
    edit,
    seats,
    definitions,
    colorOf: (agent?: string) =>
      toneRole(agentTone(definitions.find(({ name }) => name === agent)?.color)),
    setLineup,
    begin,
    problem,
    editor,
  };
};

export type CouncilDraft = ReturnType<typeof useCouncil>;
