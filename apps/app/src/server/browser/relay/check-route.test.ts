import { expect, test } from 'bun:test';

import { PANE_CHECK_PATH } from '@visor/shared/browser/browser-pane-check';

import { createPaneCheckRoutes } from './check-route';

const navigate = (path: string, method = 'GET') =>
  createPaneCheckRoutes().request(path, { method });

test('the check address answers 204 for any well-formed nonce, and never caches', async () => {
  for (const nonce of ['0123456789abcdef0123456789abcdef', 'f'.repeat(32)]) {
    const answer = await navigate(`${PANE_CHECK_PATH}/${nonce}`);

    expect(answer.status).toBe(204);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(await answer.text()).toBe('');
  }
});

test('anything else under the check address is not found', async () => {
  for (const path of [
    `${PANE_CHECK_PATH}/${'A'.repeat(32)}`,
    `${PANE_CHECK_PATH}/${'a'.repeat(31)}`,
    `${PANE_CHECK_PATH}/${'a'.repeat(32)}/more`,
  ]) {
    expect((await navigate(path)).status).toBe(404);
  }

  expect((await navigate(`${PANE_CHECK_PATH}/${'a'.repeat(32)}`, 'POST')).status).toBe(404);
});
