import { expect, test } from 'bun:test';

import { type RexActionName, RexActionSchema } from './rex';

const BLOCK = 'block:01a1fa04-c956-7f23-b7e7-0c10b13e4b0c';

// One body per action as the iPhone's JSONEncoder writes it: no key for a nil field, and the pane on
// screen in `block` whatever the action.
const SENT: Record<RexActionName, string> = {
  'split-right': `{"action":"split-right","block":"${BLOCK}"}`,
  'split-down': `{"action":"split-down","block":"${BLOCK}"}`,
  close: `{"action":"close","block":"${BLOCK}"}`,
  zoom: `{"action":"zoom","block":"${BLOCK}"}`,
  balance: `{"action":"balance","block":"${BLOCK}"}`,
  'next-pane': `{"action":"next-pane","block":"${BLOCK}"}`,
  'previous-pane': `{"action":"previous-pane","block":"${BLOCK}"}`,
  'new-tab': `{"action":"new-tab","block":"${BLOCK}"}`,
  'next-tab': `{"action":"next-tab","block":"${BLOCK}"}`,
  'previous-tab': `{"action":"previous-tab","block":"${BLOCK}"}`,
  'go-to-tab': `{"action":"go-to-tab","block":"${BLOCK}","index":3}`,
  'new-session': '{"action":"new-session"}',
  popup: `{"action":"popup","block":"${BLOCK}","name":"lazygit"}`,
  'new-agent': `{"action":"new-agent","block":"${BLOCK}","agent":"pi","place":{"kind":"project","path":"/work/visor"}}`,
};

test.each(Object.entries(SENT))('takes the phone’s %s', (action, body) => {
  expect(RexActionSchema.parse(JSON.parse(body)).action).toBe(action as RexActionName);
});

test('keeps the fields an action uses', () => {
  expect(RexActionSchema.parse(JSON.parse(SENT['go-to-tab']))).toEqual({
    action: 'go-to-tab',
    index: 3,
  });
  expect(RexActionSchema.parse(JSON.parse(SENT['new-agent']))).toEqual({
    action: 'new-agent',
    block: BLOCK,
    agent: 'pi',
    place: { kind: 'project', path: '/work/visor' },
  });
});

test('refuses an action without the field it needs', () => {
  for (const body of [
    { action: 'go-to-tab' },
    { action: 'popup', block: BLOCK },
    { action: 'new-agent', agent: 'pi' },
    { action: 'new-agent', place: { kind: 'home' } },
    { action: 'format-disk' },
  ])
    expect(RexActionSchema.safeParse(body).success).toBe(false);
});
