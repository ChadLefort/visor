import { memberTitle } from '@visor/shared/agents/council';
import type { CouncilLineup, CouncilMember, CouncilSlot } from '@visor/shared/agents/council';
import {
  changeApply,
  changeSlot,
  MEMBER_ROLES,
  removeApply,
  removeSlot,
} from '@visor/shared/agents/council-lineup';
import type { Part, SlotChange } from '@visor/shared/agents/council-lineup';

export type Seat = { part: Part | 'apply'; slot: CouncilSlot; title: string };

const PARTS = ['workers', 'reviewers'] as const;

type Named = Pick<CouncilMember, 'role' | 'number'>;

export const memberName = (member: Named, beside: readonly Pick<Named, 'role'>[]) =>
  member.role === 'reviewer' && beside.filter(({ role }) => role === 'reviewer').length === 1
    ? 'Reviewer'
    : memberTitle(member);

export const seatRow = (id: string) => `seat:${id}`;

export const seatsOf = (lineup: CouncilLineup): Seat[] => [
  ...PARTS.flatMap((part) => {
    const role = MEMBER_ROLES[part];
    const beside = lineup[part].map(() => ({ role }));

    return lineup[part].map((slot, at) => ({
      part,
      slot,
      title: memberName({ role, number: at + 1 }, beside),
    }));
  }),
  ...(lineup.apply ? [{ part: 'apply' as const, slot: lineup.apply, title: 'Apply' }] : []),
];

export const changeSeat = (lineup: CouncilLineup, { part, slot }: Seat, change: SlotChange) =>
  part === 'apply' ? changeApply(lineup, change) : changeSlot(lineup, part, slot.id, change);

export const removeSeat = (lineup: CouncilLineup, { part, slot }: Seat) =>
  part === 'apply' ? removeApply(lineup) : removeSlot(lineup, part, slot.id);
