import { expect, test } from 'bun:test';

import { RexActionSchema } from './rex';
import { block, sent } from './rex-actions.fixtures.json';

// The bodies the iPhone's RexAction encodes, which its tests check against this file.
test.each(sent.map((body) => [JSON.stringify(body), body]))(
  'keeps all the phone sends in %s',
  (_, body) => {
    expect<unknown>(RexActionSchema.parse(body)).toEqual(body);
  },
);

test('refuses an action without the field it needs', () => {
  for (const body of [
    { action: 'go-to-tab' },
    { action: 'popup', block },
    { action: 'new-agent', agent: 'pi' },
    { action: 'new-agent', place: { kind: 'home' } },
    { action: 'format-disk' },
    { action: 'close-window' },
    { action: 'move-pane', block, target: block, side: 'middle' },
    { action: 'break-out' },
    { action: 'close-window', window: 'session:1' },
    { action: 'rename-window', window: 'window:1' },
    { action: 'rename-session', label: 'x'.repeat(129) },
  ])
    expect(RexActionSchema.safeParse(body).success).toBe(false);
});
