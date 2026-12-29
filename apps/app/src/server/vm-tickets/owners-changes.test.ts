import { expect, test } from 'bun:test';

import { apiPath } from '@visor/shared/api/api-paths';

import { defaultSettings } from '~/server/settings/settings';

import type { TicketGrant } from './grants';
import { ownersChange } from './owners-changes';

const KEY = 'PROJ-7';
const HOLD = { pull: 'https://github.com/acme/site/pull/7', since: '2026-12-29T00:00:00.000Z' };

const grantWith = (holds: Partial<TicketGrant>): TicketGrant => ({
  vm: '/work/site',
  project: '/work/site',
  mode: 'manual',
  branches: [],
  ...holds,
});

const changeOf = (
  path: 'sendMessage' | 'withdrawMessage' | 'stopChat',
  body: object,
  grant: TicketGrant,
) =>
  ownersChange(
    new Request(`http://visor${apiPath(path, { key: KEY })}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    KEY,
    { grant, settings: defaultSettings() },
  );

test.each([
  ['the reply that let it go', { requestId: 'push-it-1' }, HOLD],
  ['another message', { requestId: 'docs-too-1' }, undefined],
  ['messages sent on at once', { requestId: 'send-now:1:2' }, HOLD],
  ['a message the VM doesn’t name', {}, HOLD],
])('taking back %s', async (_what, named, pushHold) => {
  const grant = grantWith({ releasedHold: { ...HOLD, requestId: 'push-it-1' } });
  const change = await changeOf('withdrawMessage', { id: '1' }, grant);

  change?.(grant, { answer: { content: 'Push it.', images: [], ...named } });
  expect(grant.pushHold).toEqual(pushHold);
});

test('taking back a message puts the hold back when the VM’s answer is lost', async () => {
  const grant = grantWith({ releasedHold: { ...HOLD, requestId: 'push-it-1' } });

  (await changeOf('withdrawMessage', { id: '1' }, grant))?.(grant);
  expect(grant).toEqual(grantWith({ pushHold: HOLD }));
});

test('a reply lets go only the hold it was sent under', async () => {
  const grant = grantWith({ pushHold: HOLD });
  const newer = { ...HOLD, since: '2026-12-29T00:01:00.000Z' };
  const body = { content: 'Push it.', requestId: 'push-it-1' };
  const change = await changeOf('sendMessage', body, { ...grant });

  grant.pushHold = newer;
  change?.(grant, { answer: undefined });
  expect(grant.pushHold).toEqual(newer);
});

test.each([
  ['answered', { answer: undefined }, undefined],
  ['never answered', undefined, HOLD],
])('a reply the VM %s', async (_what, passed, pushHold) => {
  const grant = grantWith({ pushHold: HOLD });
  const body = { content: 'Push it.', requestId: 'push-it-1' };

  (await changeOf('sendMessage', body, grant))?.(grant, passed);
  expect(grant.pushHold).toEqual(pushHold);
});

test('stopping puts back the hold a reply let go', async () => {
  const grant = grantWith({ releasedHold: { ...HOLD, requestId: 'push-it-1' } });

  (await changeOf('stopChat', {}, grant))?.(grant, { answer: { ok: true } });
  expect(grant).toEqual(grantWith({ pushHold: HOLD }));
});

test('words for a subagent leave the hold, even after a space', async () => {
  const body = { content: ' @agent:1 look again', readMentions: true, requestId: 'look-1' };

  expect(await changeOf('sendMessage', body, grantWith({ pushHold: HOLD }))).toBeUndefined();
});
