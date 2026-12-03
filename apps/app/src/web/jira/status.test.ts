import { expect, test } from 'bun:test';

import { boardStatusNames, DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';

import { statusStage } from './status';

const stage = (status: string, category?: Parameters<typeof statusStage>[2]) =>
  statusStage(status, DEFAULT_JIRA_BOARD, category);

test('each board lane is its own stage, in board order', () => {
  expect(boardStatusNames(DEFAULT_JIRA_BOARD).map((status) => stage(status))).toEqual([
    'new',
    'building',
    'review',
    'done',
  ]);
});

test('other workflows’ names for the same steps match their lane, whatever the case', () => {
  expect(stage('Backlog')).toBe('new');
  expect(stage('In Development', 'indeterminate')).toBe('building');
  expect(stage('Code Review', 'indeterminate')).toBe('review');
  expect(stage(' qa passed ')).toBe('approved');
  expect(stage('Closed', 'done')).toBe('done');
  expect(stage("Won't Do", 'done')).toBe('stopped');
});

test('a status off the board follows Jira’s category', () => {
  expect(stage('Waiting for Info', 'indeterminate')).toBe('building');
  expect(stage('Parked', 'done')).toBe('done');
  expect(stage('Triage', 'new')).toBe('new');
  expect(stage('Mystery')).toBe('new');
});

test("a configured board's lanes take its stages ahead of the common names", () => {
  const board: JiraBoard = {
    name: 'TEST Bug triage',
    projectKeys: ['TEST'],
    columns: [
      { name: 'Verify', statuses: [{ id: '10', name: 'Ready for QA' }] },
      { name: 'Fixing', statuses: [{ id: '3', name: 'In Progress' }] },
      {
        name: 'Shipped',
        statuses: [
          { id: '11', name: 'Shipped' },
          { id: '12', name: 'Parked' },
        ],
      },
    ],
    stages: { 10: 'testing', 3: 'building', 11: 'merged', 12: 'ignore' },
  };

  expect(statusStage('ready for qa', board)).toBe('testing');
  expect(statusStage('Shipped', board, 'done')).toBe('merged');
  expect(statusStage('Parked', board, 'done')).toBe('done');
  expect(statusStage('Mystery', board)).toBe('new');
  expect(statusStage('In Review', board)).toBe('review');
});
