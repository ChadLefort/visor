import { expect, test } from 'bun:test';

import type { TicketState } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';

import { lookOf } from './run-report';
import type { RunRead } from './run-report';

const said = (text: string): Message => ({ id: text, role: 'assistant', text });

const look = (ticket: Partial<TicketState>, read: Partial<RunRead> = {}) =>
  lookOf(
    {
      ticket: { kind: 'chat', status: 'waiting', stage: '', results: [], ...ticket } as TicketState,
      messages: [said('On it.')],
      busy: false,
      ...read,
    },
    () => DEFAULT_WORKFLOW,
  );

test("a run whose own council or split waits on the owner isn't handed back", () => {
  const waits = 'Proposed the co-review council, waiting for you to start it.';

  expect(look({})).toMatchObject({ state: 'handed-back' });
  expect(look({}, { waits })).toMatchObject({
    state: 'waiting',
    waiting: 'question',
    question: waits,
  });
  expect(look({}, { waits, busy: true })).toEqual({
    state: 'working',
    answer: 'On it.',
    mark: expect.any(String),
  });
  expect(look({ status: 'running' }, { waits })).toMatchObject({ state: 'working' });
});

test('a run that finds nothing to change reports what it found, not the stages it skipped', () => {
  const results = [
    { stage: 'implement', outcome: 'completed', summary: 'The API already does this.' },
    { stage: 'review', outcome: 'skipped', summary: 'No changes needed.' },
  ] as TicketState['results'];

  const reported: Message = { id: 'stage', role: 'tool', text: '', toolName: 'stage' };

  expect(
    look(
      { kind: 'coding', status: 'completed', stage: 'review', results },
      { messages: [said('On it.'), reported] },
    ),
  ).toMatchObject({ state: 'handed-back', answer: 'The API already does this.' });
});
