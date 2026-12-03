import { expect, test } from 'bun:test';

import type { JiraBoard } from '@visor/shared/jira/jira-panel';

import { mappingCards, placeStatus, warningText } from './mapping-lanes';

const board: JiraBoard = {
  id: 1,
  name: 'TEST Sprint board',
  projectKeys: ['TEST'],
  columns: [
    { name: 'In Development', statuses: [{ id: '1', name: 'In Development' }] },
    {
      name: 'In QA',
      statuses: [
        { id: '2', name: 'In QA' },
        { id: '3', name: 'QA Passed' },
      ],
    },
    {
      name: 'Done',
      statuses: [
        { id: '4', name: 'Done' },
        { id: '5', name: "Won't Do" },
      ],
    },
    { name: 'In Progress', statuses: [{ id: '6', name: 'In Progress' }] },
  ],
  stages: { 1: 'building', 2: 'testing', 3: 'approved', 4: 'ignore', 5: 'ignore' },
};

test('cards keep board order, and name their column only when it is split', () => {
  expect(mappingCards(board)).toEqual([
    { id: '1', name: 'In Development', place: 'building' },
    { id: '2', name: 'In QA', place: 'testing' },
    { id: '3', name: 'QA Passed', column: 'In QA', place: 'approved' },
    // Done's statuses share Ignored, so neither needs its column.
    { id: '4', name: 'Done', place: 'ignore' },
    { id: '5', name: "Won't Do", place: 'ignore' },
    { id: '6', name: 'In Progress' },
  ]);

  const moved = mappingCards(placeStatus(board, '5', 'stopped'));

  expect(moved.slice(3, 5)).toEqual([
    { id: '4', name: 'Done', place: 'ignore' },
    { id: '5', name: "Won't Do", column: 'Done', place: 'stopped' },
  ]);
});

test('warnings say what is missing in a line', () => {
  expect(warningText({ kind: 'unmapped', column: 'In Progress', statuses: ['In Progress'] })).toBe(
    "In Progress is new. Visor won't act on it until you map it.",
  );
  expect(warningText({ kind: 'unmapped', column: 'QA', statuses: ['In QA', 'QA Passed'] })).toBe(
    "In QA and QA Passed are new. Visor won't act on them until you map them.",
  );
  expect(warningText({ kind: 'uncovered', stage: 'building', removed: false })).toBe(
    "Building has no status, so intake can't start tickets.",
  );
  expect(warningText({ kind: 'uncovered', stage: 'approved', removed: true })).toBe(
    "QA passed has no status since its column left the board. Visor can't tell when a ticket gets there.",
  );
});
