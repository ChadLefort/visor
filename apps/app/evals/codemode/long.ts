import type { EvalCase } from '../chats/case';
import { passes } from '../checks/checks';
import { STORE_APP } from './store-app';

const WISHLIST_WORKS = `
  const { handle } = await import('./src/http/router.ts');
  const wrong = (what) => { console.error(what); process.exit(1); };
  if (handle('POST', '/wishlist', { id: 'mug' }).status !== 201) wrong('add');
  if (handle('POST', '/wishlist', { id: 'boat' }).status !== 400) wrong('refuse');
  if (handle('POST', '/wishlist/mug/move').status >= 400) wrong('move');
  if (handle('GET', '/wishlist').body.length !== 0) wrong('still listed');
  if (handle('GET', '/cart').body[0].id !== 'mug') wrong('not in the cart');
`;

const DISCOUNT_WORKS = `
  const { handle } = await import('./src/http/router.ts');
  handle('POST', '/cart', { id: 'chair' });
  if (handle('POST', '/orders', { percentOff: 10 }).body.cents !== 13410) process.exit(1);
  handle('POST', '/cart', { id: 'chair' });
  if (handle('POST', '/orders', { percentOff: 150 }).status !== 400) process.exit(1);
`;

const RENAMED = `
  const { handle } = await import('./src/http/router.ts');
  await import('./src/basket/service.ts');
  if (handle('POST', '/basket', { id: 'mug' }).status !== 201) process.exit(1);
  if (handle('GET', '/cart').status !== 404) process.exit(1);
`;

export const LONG_EITHER: EvalCase[] = [
  {
    name: 'long-wishlist',
    where: 'project',
    script: 'either',
    timeoutMs: 400_000,
    files: STORE_APP,
    turns: [
      'Add a wishlist, built the way the cart is: GET /wishlist, POST /wishlist with an id, and DELETE /wishlist/:id. Only products we sell. Add tests.',
      'Now POST /wishlist/:id/move should put it in the cart and take it off the wishlist. Test that too.',
    ],
    checks: [passes('bun', 'test'), passes('bun', '-e', WISHLIST_WORKS)],
  },
  {
    name: 'long-discount',
    where: 'project',
    script: 'either',
    timeoutMs: 400_000,
    files: STORE_APP,
    turns: [
      'Customers say their discount is not taken off when they order. Find out why and fix it, with a test.',
      'Also refuse discounts below 0 or above 100 with a 400, and test that.',
    ],
    checks: [passes('bun', 'test'), passes('bun', '-e', DISCOUNT_WORKS)],
  },
  {
    name: 'long-rename',
    where: 'project',
    script: 'either',
    heldOut: true,
    timeoutMs: 400_000,
    files: STORE_APP,
    turns: [
      'Which files know about the cart, and what does each use from it?',
      'We call it basket from now on. Rename the folder, the files, the functions and the routes, and make sure the tests pass.',
    ],
    checks: [passes('bun', 'test'), passes('bun', '-e', RENAMED)],
  },
];
