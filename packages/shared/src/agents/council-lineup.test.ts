import { describe, expect, it } from 'bun:test';

import { COUNCIL_NEEDS_REQUEST } from './council';
import type { CouncilLineup, CouncilSlot } from './council';
import {
  addApply,
  addSlot,
  canAddSlot,
  changeApply,
  changeSlot,
  copiesLimit,
  editProblem,
  removeApply,
  removeSlot,
  startLabel,
} from './council-lineup';
import type { Part } from './council-lineup';
import cases from './council-lineup.fixtures.json';

type EditCase = { name: string; from: CouncilLineup; to: CouncilLineup } & (
  | { edit: 'add'; part: Part }
  | { edit: 'remove' | 'change'; part: Part; slot: CouncilSlot }
  | { edit: 'changeApply'; slot: CouncilSlot }
  | { edit: 'addApply' | 'removeApply' }
);

type LimitCase = {
  name: string;
  lineup: CouncilLineup;
  canAdd: Record<Part, boolean>;
  copies: Partial<Record<string, number>>;
  start: string;
};

const PARTS: Part[] = ['workers', 'reviewers'];

const [{ from: review }] = cases.edits as unknown as [EditCase];

const UNSET = { agent: undefined, model: undefined, focus: undefined, task: undefined };

const edited = (item: EditCase) => {
  switch (item.edit) {
    case 'add':
      return addSlot(item.from, item.part);
    case 'remove':
      return removeSlot(item.from, item.part, item.slot.id);
    case 'change':
      return changeSlot(item.from, item.part, item.slot.id, { ...UNSET, ...item.slot });
    case 'addApply':
      return addApply(item.from);
    case 'changeApply':
      return changeApply(item.from, { ...UNSET, ...item.slot });
    case 'removeApply':
      return removeApply(item.from);
  }
};

describe('editing a lineup', () => {
  it.each(cases.edits as EditCase[])('$name', (item) => {
    expect(edited(item)).toStrictEqual(item.to);
  });
});

describe('role limits', () => {
  it.each(cases.limits as LimitCase[])('$name', ({ lineup, canAdd, copies, start }) => {
    const limits = PARTS.flatMap((part) =>
      lineup[part].map(({ id }) => [id, copiesLimit(lineup, part, id)]),
    );

    expect(PARTS.map((part) => canAddSlot(lineup, part))).toEqual(
      PARTS.map((part) => canAdd[part]),
    );
    expect(Object.fromEntries(limits)).toEqual(copies);
    expect(startLabel(lineup)).toBe(start);
  });
});

it.each(cases.requests)('holds a council back until it has a request: "$request"', (item) => {
  const problem = editProblem({ id: 'p1', request: item.request, lineup: review });

  expect(problem).toBe(item.blocked ? COUNCIL_NEEDS_REQUEST : undefined);
});

it('refuses an Apply agent on a council that only reviews', () => {
  expect(editProblem({ id: 'p', request: 'x', lineup: addApply(review) })).toBe(
    'Only a council that makes changes applies them.',
  );
});
