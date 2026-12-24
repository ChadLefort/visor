import { expect, it } from 'bun:test';

import { DEMO_JIRA_BOARD } from '../jira-boards';
import { DEVBOX, MAC_MINI, PEER } from '../linked';
import { OPEN_TICKET, OPEN_TICKET_BOARD } from '../open-ticket';
import { storiesOf } from './story-app.fixture';

const told = (...flags: string[]) => storiesOf(flags, '/home/development/test-chambers').stories;

it('changes nothing about a demo without a story', () => {
  const plain = told();

  expect(plain).toMatchObject({ files: {}, settings: {}, cards: [], models: [], replies: [] });
  expect(plain.machines).toEqual([PEER]);
  expect(plain.runs(OPEN_TICKET)).toBe(true);
});

it('names each linked machine once, however many stories use it', () => {
  const { machines } = told(
    '--linked',
    '--open-ticket',
    '--dev-servers',
    '--end-to-end-tests',
    '--split-parts',
  );

  expect(machines).toEqual([MAC_MINI, DEVBOX]);
});

it('leaves out the runs of every story, and shows the whole board when it needs you', () => {
  const open = told('--open-ticket');

  expect(open.settings.jiraBoard).toEqual(OPEN_TICKET_BOARD);
  expect([OPEN_TICKET, 'TEST-431', 'TEST-428'].filter(open.runs)).toEqual(['TEST-431', 'TEST-428']);

  const needs = told('--open-ticket', '--needs-story', '--sealed');

  expect(needs.settings.jiraBoard).toEqual(DEMO_JIRA_BOARD);
  expect([OPEN_TICKET, 'TEST-431', 'TEST-428'].filter(needs.runs)).toEqual(['TEST-428']);
});
