import { expect, it } from 'bun:test';

import type { JiraBoard } from '@visor/shared/jira/jira-panel';

import { addStatuses, boardStatusNames, statusChips } from './move-to-statuses';

const board: JiraBoard = {
  id: 7,
  name: 'Delivery',
  projectKeys: ['PROJ'],
  columns: [
    { name: 'Doing', statuses: [{ id: '1', name: 'In Progress' }] },
    {
      name: 'Review',
      statuses: [
        { id: '2', name: 'In Review' },
        { id: '3', name: 'in progress' },
      ],
    },
  ],
  stages: { 1: 'building', 2: 'review', 3: 'building' },
};

const names = ['In Progress', 'In Review'];

it("reads a board's statuses in board order, each once whatever the case, and none from the built-in one", () => {
  expect(boardStatusNames(board)).toEqual(names);
  expect(boardStatusNames({ ...board, id: undefined })).toEqual([]);
});

it('picks a saved status in any case, spelled as saved, and keeps one the board lacks after the rest', () => {
  expect(statusChips(names, ['Shipped', 'in review', 'Shipped'])).toEqual([
    { name: 'In Progress', onBoard: true },
    { name: 'in review', onBoard: true },
    { name: 'Shipped', onBoard: false },
  ]);
});

it('adds typed statuses as the board spells them, once whatever the case, in chip order', () => {
  expect(addStatuses(names, ['Blocked'], ' blocked, in review ,, Deployed')).toEqual([
    'In Review',
    'Blocked',
    'Deployed',
  ]);
});
