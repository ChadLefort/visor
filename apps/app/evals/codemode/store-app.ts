const STORE = `export const createStore = <T extends { id: string }>() => {
  const items = new Map<string, T>();

  return {
    all: () => [...items.values()],
    get: (id: string) => items.get(id),
    put: (item: T) => {
      items.set(item.id, item);

      return item;
    },
    remove: (id: string) => items.delete(id),
    clear: () => items.clear(),
  };
};
`;

const ROUTER = `import { cartRoutes } from '../cart/routes';
import { orderRoutes } from '../orders/routes';

export type Request = { params: Record<string, string>; body?: unknown };
export type Reply = { status: number; body?: unknown };
export type Route = (request: Request) => Reply;

const routes: Record<string, Route> = { ...cartRoutes, ...orderRoutes };

const matchPath = (pattern: string, path: string) => {
  const wanted = pattern.split('/');
  const given = path.split('/');

  if (wanted.length !== given.length) return undefined;

  const params: Record<string, string> = {};

  for (const [index, part] of wanted.entries()) {
    if (part.startsWith(':')) params[part.slice(1)] = given[index] ?? '';
    else if (part !== given[index]) return undefined;
  }

  return params;
};

export const handle = (method: string, path: string, body?: unknown): Reply => {
  for (const [key, route] of Object.entries(routes)) {
    const [routeMethod = '', pattern = ''] = key.split(' ');
    const params = routeMethod === method ? matchPath(pattern, path) : undefined;

    if (params) return route({ params, body });
  }

  return { status: 404, body: { error: 'Not found' } };
};
`;

const VALIDATE = `export const readId = (body: unknown) => {
  const id = (body as { id?: unknown } | undefined)?.id;

  if (typeof id !== 'string' || !id) throw new Error('id is missing');

  return id;
};

export const readCount = (body: unknown) => {
  const count = (body as { count?: unknown } | undefined)?.count ?? 1;

  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) {
    throw new Error('count must be a whole number above 0');
  }

  return count;
};
`;

const CATALOG = `export const CATALOG: Record<string, { title: string; cents: number }> = {
  mug: { title: 'Mug', cents: 1250 },
  lamp: { title: 'Lamp', cents: 6100 },
  chair: { title: 'Chair', cents: 14900 },
  poster: { title: 'Poster', cents: 899 },
};
`;

const CART_SERVICE = `import { CATALOG } from '../catalog/catalog';
import { linePrice } from '../pricing/line';
import { cartStore } from './store';

export const addToCart = (id: string, count: number) => {
  if (!CATALOG[id]) throw new Error('No such product');

  return cartStore.put({ id, count: (cartStore.get(id)?.count ?? 0) + count });
};

export const removeFromCart = (id: string) => cartStore.remove(id);

export const cartLines = () =>
  cartStore.all().map(({ id, count }) => ({ id, count, cents: linePrice(id, count) }));
`;

const CART_ROUTES = `import type { Route } from '../http/router';
import { readCount, readId } from '../http/validate';
import { addToCart, cartLines, removeFromCart } from './service';

export const cartRoutes: Record<string, Route> = {
  'GET /cart': () => ({ status: 200, body: cartLines() }),
  'POST /cart': ({ body }) => {
    try {
      return { status: 201, body: addToCart(readId(body), readCount(body)) };
    } catch (error) {
      return { status: 400, body: { error: (error as Error).message } };
    }
  },
  'DELETE /cart/:id': ({ params }) => ({ status: removeFromCart(params.id ?? '') ? 204 : 404 }),
};
`;

const ORDER_SERVICE = `import { cartLines } from '../cart/service';
import { cartStore } from '../cart/store';
import { discounted } from '../pricing/discount';
import { orderStore } from './store';

let next = 1;

export const placeOrder = (percentOff = 0) => {
  const lines = cartLines();

  if (!lines.length) throw new Error('The cart is empty');

  const cents = discounted(
    lines.reduce((sum, line) => sum + line.cents, 0),
    percentOff,
  );

  cartStore.clear();

  return orderStore.put({ id: \`order-\${next++}\`, lines, cents });
};
`;

const ORDER_ROUTES = `import type { Route } from '../http/router';
import { placeOrder } from './service';
import { orderStore } from './store';

export const orderRoutes: Record<string, Route> = {
  'GET /orders/:id': ({ params }) => {
    const order = orderStore.get(params.id ?? '');

    return order ? { status: 200, body: order } : { status: 404 };
  },
  'POST /orders': ({ body }) => {
    try {
      const { percentOff } = (body ?? {}) as { percentOff?: number };

      return { status: 201, body: placeOrder(percentOff) };
    } catch (error) {
      return { status: 400, body: { error: (error as Error).message } };
    }
  },
};
`;

const CART_TEST = `import { beforeEach, expect, test } from 'bun:test';

import { handle } from '../http/router';
import { cartStore } from './store';

beforeEach(() => cartStore.clear());

test('adds, lists and removes', () => {
  expect(handle('POST', '/cart', { id: 'mug', count: 2 }).status).toBe(201);
  expect(handle('GET', '/cart').body).toEqual([{ id: 'mug', count: 2, cents: 2500 }]);
  expect(handle('DELETE', '/cart/mug').status).toBe(204);
  expect(handle('DELETE', '/cart/mug').status).toBe(404);
});

test('refuses what is not sold', () => {
  expect(handle('POST', '/cart', { id: 'boat' }).status).toBe(400);
});
`;

const ORDER_TEST = `import { expect, test } from 'bun:test';

import { handle } from '../http/router';

test('places an order and empties the cart', () => {
  handle('POST', '/cart', { id: 'lamp' });

  expect(handle('POST', '/orders').body).toMatchObject({ cents: 6100 });
  expect(handle('GET', '/cart').body).toEqual([]);
});
`;

export const STORE_APP = {
  'AGENTS.md':
    'A small store without a framework. Each feature has a folder with routes, service and store. Run `bun test`.\n',
  'src/lib/store.ts': STORE,
  'src/http/router.ts': ROUTER,
  'src/http/validate.ts': VALIDATE,
  'src/catalog/catalog.ts': CATALOG,
  'src/cart/store.ts':
    "import { createStore } from '../lib/store';\n\nexport const cartStore = createStore<{ id: string; count: number }>();\n",
  'src/cart/service.ts': CART_SERVICE,
  'src/cart/routes.ts': CART_ROUTES,
  'src/cart/cart.test.ts': CART_TEST,
  'src/orders/store.ts':
    "import { createStore } from '../lib/store';\n\ntype Line = { id: string; count: number; cents: number };\n\nexport const orderStore = createStore<{ id: string; lines: Line[]; cents: number }>();\n",
  'src/orders/service.ts': ORDER_SERVICE,
  'src/orders/routes.ts': ORDER_ROUTES,
  'src/orders/orders.test.ts': ORDER_TEST,
  'src/pricing/line.ts':
    "import { CATALOG } from '../catalog/catalog';\n\nexport const linePrice = (id: string, count: number) => (CATALOG[id]?.cents ?? 0) * count;\n",
  'src/pricing/discount.ts':
    'export const discounted = (cents: number, percentOff: number) => cents - Math.floor(percentOff / 100) * cents;\n',
};
