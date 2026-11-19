import {
  APPLY_SLOT,
  COUNCIL_REVIEWER_LIMIT,
  COUNCIL_WORKER_LIMIT,
  type CouncilLineup,
  type CouncilMember,
  type CouncilSlot,
  type EditCouncil,
  EditCouncilSchema,
  slotId,
} from '@visor/shared/council';

export type Part = 'workers' | 'reviewers';

/** Who each part of the lineup runs as. */
export const MEMBER_ROLES = {
  workers: 'worker',
  reviewers: 'reviewer',
} as const satisfies Record<Part, CouncilMember['role']>;

const LIMITS: Record<Part, number> = {
  workers: COUNCIL_WORKER_LIMIT,
  reviewers: COUNCIL_REVIEWER_LIMIT,
};

/** How many run, counting each slot's copies. */
const total = (slots: readonly CouncilSlot[]) => slots.reduce((sum, slot) => sum + slot.count, 0);

/** The most copies one slot can take beside the others in its role. */
export const copiesLimit = (lineup: CouncilLineup, role: Part, id: string) =>
  LIMITS[role] - total(lineup[role].filter((slot) => slot.id !== id));

export const canAddSlot = (lineup: CouncilLineup, role: Part) => total(lineup[role]) < LIMITS[role];

const usedIds = (lineup: CouncilLineup) =>
  new Set([...lineup.workers, ...lineup.reviewers, lineup.apply].map((slot) => slot?.id));

const nextId = (lineup: CouncilLineup, role: Part) => {
  const used = usedIds(lineup);
  let number = lineup[role].length + 1;

  while (used.has(slotId(role, number))) number += 1;

  return slotId(role, number);
};

/** One more general helper on the conversation's model, at the end of its role. */
export const addSlot = (lineup: CouncilLineup, role: Part): CouncilLineup => ({
  ...lineup,
  [role]: [...lineup[role], { id: nextId(lineup, role), count: 1 }],
});

/** Every role keeps at least one slot. */
export const removeSlot = (lineup: CouncilLineup, role: Part, id: string): CouncilLineup =>
  lineup[role].length > 1
    ? { ...lineup, [role]: lineup[role].filter((slot) => slot.id !== id) }
    : lineup;

export type SlotChange = Partial<Omit<CouncilSlot, 'id'>>;

// Unset is an absent key, as the server keeps it, so a cleared agent, model or focus reads as unset.
const withoutUnset = ({ agent, model, focus, task, ...slot }: CouncilSlot): CouncilSlot => ({
  ...slot,
  ...(agent ? { agent } : {}),
  ...(model ? { model } : {}),
  ...(focus ? { focus } : {}),
  ...(task ? { task } : {}),
});

export const changeSlot = (
  lineup: CouncilLineup,
  role: Part,
  id: string,
  change: SlotChange,
): CouncilLineup => ({
  ...lineup,
  [role]: lineup[role].map((slot) =>
    slot.id === id ? withoutUnset({ ...slot, ...change }) : slot,
  ),
});

/** A council that makes changes can name the agent that carries out the reviewers' plan. */
export const addApply = (lineup: CouncilLineup): CouncilLineup => ({
  ...lineup,
  apply: { id: APPLY_SLOT, count: 1 },
});

/** Without one, the reviewers' plan runs on a general helper, and Auto waits for the owner. */
export const removeApply = (lineup: CouncilLineup): CouncilLineup => {
  const next = { ...lineup };

  delete next.apply;

  return next;
};

export const changeApply = (lineup: CouncilLineup, change: SlotChange): CouncilLineup =>
  lineup.apply ? { ...lineup, apply: withoutUnset({ ...lineup.apply, ...change }) } : lineup;

/** Why the owner's edit can't be saved as it stands, in the schema's own words. */
export const editProblem = (edit: EditCouncil) =>
  EditCouncilSchema.safeParse(edit).error?.issues[0]?.message;

export const startLabel = (lineup: CouncilLineup) => {
  const workers = total(lineup.workers);

  return `Start ${workers} ${workers === 1 ? 'worker' : 'workers'}`;
};
