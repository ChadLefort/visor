import { useToast } from '@visor/cli-shared/components/Toast';
import { icons } from '@visor/cli-shared/theme/icons';
import { APPLY_SLOT } from '@visor/shared/agents/council';
import {
  addApply,
  addSlot,
  canAddSlot,
  MEMBER_ROLES,
  startLabel,
} from '@visor/shared/agents/council-lineup';
import type { Part } from '@visor/shared/agents/council-lineup';
import { MODE_LABELS } from '@visor/shared/agents/council-progress';
import { modelReference } from '@visor/shared/models/model-options';

import { useModelNames } from '../agents/useAgentModel';
import type { ConversationActions } from '../backend/actions';
import { useRun } from '../conversation/useRun';
import type { DockCell, DockList, DockRow } from '../dock/dock-list';
import { OPENS } from '../dock/dock-list';
import { useChat } from '../screen/store';
import { removeSeat, seatRow } from './seats';
import type { Seat } from './seats';
import type { CouncilDraft } from './useCouncil';

const oneLine = (text = '') => text.replaceAll(/\s+/g, ' ').trim();

const useSeatCells = ({ colorOf, seats }: CouncilDraft) => {
  const modelName = useModelNames(seats.some(({ slot }) => slot.model));

  return ({ title, slot }: Seat): DockCell[] => {
    const { agent, model, count, focus } = slot;

    const settings = model && [
      modelName(modelReference(model.provider, model.modelId)),
      model.thinkingLevel,
    ];

    return [
      { text: count > 1 ? `${title} ×${count}` : title, color: 'text', lit: true },
      { text: agent ?? 'General helper', color: colorOf(agent), bold: true },
      { text: settings?.filter(Boolean).join(' ') ?? 'Default model', color: 'purple' },
      { text: oneLine(focus) },
    ];
  };
};

const useCardMoves = (council: CouncilDraft, actions: ConversationActions) => {
  const { toast } = useToast();
  const attempt = useRun();
  const select = useChat((state) => state.select);
  const { proposal, edit, seats, setLineup, begin } = council;
  const { lineup } = edit;

  const add = (part: Part) => {
    if (!canAddSlot(lineup, part)) {
      return toast(`No room for another ${MEMBER_ROLES[part]}.`, 'info');
    }

    const next = addSlot(lineup, part);
    const added = next[part].at(-1);

    if (setLineup(next) && added) select('dock', seatRow(added.id));
  };

  const remove = (seat: Seat) => {
    const next = removeSeat(lineup, seat);
    const at = seats.indexOf(seat);
    const beside = seats[at + 1] ?? seats[at - 1];

    if (seat.part !== 'apply' && next === lineup) {
      return toast(`Keep at least one ${MEMBER_ROLES[seat.part]}.`, 'info');
    }

    if (setLineup(next) && beside) select('dock', seatRow(beside.slot.id));
  };

  const start = () => {
    const wrong = proposal?.problems[0];
    const seat = seats.find(({ slot }) => slot.id === wrong?.slot);

    if (wrong) toast(`${seat?.title ?? 'The council'}: ${wrong.problem}`, 'error');
    else begin();
  };

  return { add, remove, start, dismiss: () => attempt(() => actions.dismissCouncil(edit.id)) };
};

const useSeatRows = (council: CouncilDraft, moves: ReturnType<typeof useCardMoves>) => {
  const open = useChat((state) => state.open);
  const cellsOf = useSeatCells(council);
  const { proposal, seats, setLineup } = council;
  const { lineup } = council.edit;
  const { add, remove, dismiss } = moves;

  const rows = seats.map((seat): DockRow => {
    const { id } = seat.slot;
    const problem = proposal?.problems.find(({ slot }) => slot === id)?.problem;

    return {
      id: seatRow(id),
      cells: cellsOf(seat),
      end: [OPENS],
      about: problem ? { text: problem, color: 'error' } : undefined,
      open: () => open('seat', id),
      keys: {
        a: () => add(seat.part === 'reviewers' ? 'reviewers' : 'workers'),
        x: () => remove(seat),
        X: dismiss,
      },
    };
  });

  if (lineup.mode === 'review' || lineup.apply) return rows;

  const applies: DockRow = {
    id: 'council:apply',
    cells: [
      { text: 'Apply', color: 'text', lit: true },
      { text: 'A general helper carries out the plan' },
    ],
    end: [OPENS],
    open: () => {
      if (setLineup(addApply(lineup))) open('seat', APPLY_SLOT);
    },
    keys: { a: () => add('workers'), X: dismiss },
  };

  return [...rows, applies];
};

export const useCouncilCard = (
  council: CouncilDraft,
  actions: ConversationActions,
): DockList | undefined => {
  const edit = useChat((state) => state.edit);
  const moves = useCardMoves(council, actions);
  const seats = useSeatRows(council, moves);
  const { proposal, setLineup } = council;
  const { request, lineup } = council.edit;
  const { add, start, dismiss } = moves;

  if (!proposal) return undefined;

  const keys = { a: () => add('workers'), X: dismiss };
  const digest = lineup.digest ? icons.checkmark : icons.circle;

  return {
    id: 'council-card',
    title: `Council: ${proposal.council}`,
    detail: MODE_LABELS[lineup.mode],
    icon: icons.robot,
    tone: 'warn',
    problem: council.problem,
    button: { label: startLabel(lineup), run: start },
    ask: 'Start the council, or say what to change...',
    long: true,
    open: true,
    tips: [
      { key: 'enter', label: 'Change' },
      { key: 'a', label: 'Add a worker', run: keys.a },
      { key: 'x', label: 'Remove' },
      { key: 'X', label: 'Dismiss', run: dismiss },
      { key: 'ctrl+y', label: 'Start', run: start },
    ],
    rows: [
      {
        id: 'council:request',
        cells: [{ text: 'Request', color: 'text', lit: true }, { text: oneLine(request) }],
        open: () => edit({ what: 'request' }, request),
        keys,
      },
      ...seats,
      {
        id: 'council:digest',
        cells: [
          { text: 'Digest', color: 'text', lit: true },
          { text: `${digest}  Give reviewers a short digest of this conversation` },
        ],
        open: () => setLineup({ ...lineup, digest: !lineup.digest }),
        keys,
      },
    ],
  };
};
