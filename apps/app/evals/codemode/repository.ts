const HANDLERS = [
  { name: 'cancel-order', guard: "requireRole(user, 'support');" },
  { name: 'close-account', guard: "if (user.role !== 'admin') throw new Error('Not allowed');" },
  { name: 'export-report', guard: '' },
  { name: 'grant-credit', guard: "assertCan(user, 'credit');" },
  { name: 'merge-customers', guard: "requireRole(user, 'admin');" },
  { name: 'refund-payment', guard: "assertCan(user, 'refund');" },
  { name: 'resend-invoice', guard: '' },
  { name: 'update-prices', guard: "if (user.role !== 'admin') throw new Error('Not allowed');" },
];

const handlerCode = ({ name, guard }: (typeof HANDLERS)[number]) =>
  [
    "import { assertCan, requireRole } from '../access/access';",
    "import type { User } from '../access/access';",
    '',
    `export const handle = async (user: User, input: { id: string; note?: string }) => {`,
    ...(guard ? [`  ${guard}`, ''] : []),
    ...Array.from(
      { length: 24 },
      (_, step) => `  await record('${name}', 'step ${step + 1}', input.id, input.note ?? '');`,
    ),
    '',
    '  return { done: true };',
    '};',
    '',
    "const record = async (...parts: string[]) => parts.join(' ');",
    '',
  ].join('\n');

export const HANDLER_FILES = {
  'src/access/access.ts': `export type User = { id: string; role: 'admin' | 'support' | 'customer' };

export const requireRole = (user: User, role: User['role']) => {
  if (user.role !== role && user.role !== 'admin') throw new Error('Not allowed');
};

export const assertCan = (user: User, action: string) => {
  if (user.role === 'customer') throw new Error(\`Not allowed to \${action}\`);
};
`,
  ...Object.fromEntries(
    HANDLERS.map((handler) => [`src/handlers/${handler.name}.ts`, handlerCode(handler)]),
  ),
};

export const HANDLER_NAMES = HANDLERS.map(({ name }) => name).join(', ');

export const PACKAGE_NAMES = ['cart', 'catalog', 'checkout', 'mail', 'search', 'users'];

export const PACKAGE_FILES = {
  'scripts/check-versions.ts': `import { Glob } from 'bun';

for await (const path of new Glob('packages/*/package.json').scan()) {
  const { version } = await Bun.file(path).json();
  const log = await Bun.file(path.replace('package.json', 'CHANGELOG.md')).text();

  if (!log.includes(\`## \${version}\`)) throw new Error(\`\${path}: no changelog entry for \${version}\`);
}

console.log('versions ok');
`,
  ...Object.fromEntries(
    PACKAGE_NAMES.flatMap((name) => [
      [
        `packages/${name}/package.json`,
        `${JSON.stringify({ name: `@shop/${name}`, version: '2.3.1', type: 'module' }, null, 2)}\n`,
      ],
      [`packages/${name}/CHANGELOG.md`, '# Changelog\n\n## 2.3.1\n\n- Smaller bundle.\n'],
    ]),
  ),
};

export const TODO_LINES = [
  { path: 'src/cart.ts', line: 4 },
  { path: 'src/cart.ts', line: 9 },
  { path: 'src/login.ts', line: 2 },
  { path: 'src/mail.ts', line: 6 },
  { path: 'src/search.ts', line: 3 },
  { path: 'src/users.ts', line: 7 },
];

const codeWithTodos = (path: string) => {
  const marked = new Set(TODO_LINES.filter((todo) => todo.path === path).map(({ line }) => line));

  return `${Array.from({ length: 12 }, (_, index) =>
    marked.has(index + 1)
      ? '// TODO: decide what happens when this is empty'
      : `export const value${index + 1} = ${index + 1};`,
  ).join('\n')}\n`;
};

export const TODO_FILES = Object.fromEntries(
  [...new Set(TODO_LINES.map(({ path }) => path))].map((path) => [path, codeWithTodos(path)]),
);

const LOG_SERVICES = ['api', 'auth', 'search'];

const isSlow = (service: number, line: number) => line % (97 + service * 40) === 0;

const LOG_LINES = 1800;

const logLine = (service: number, line: number) =>
  `2026-12-20T10:${String(Math.floor(line / 60) % 60).padStart(2, '0')}:${String(line % 60).padStart(2, '0')}Z GET /v1/item/${line} status=200 took=${isSlow(service, line) ? 2100 + line : 20 + (line % 300)}ms`;

const logLines = Array.from({ length: LOG_LINES }, (_, index) => index + 1);

export const LOG_FILES = Object.fromEntries(
  LOG_SERVICES.map((name, service) => [
    `logs/${name}.log`,
    `${logLines.map((line) => logLine(service, line)).join('\n')}\n`,
  ]),
);

export const SLOW_REQUESTS = LOG_SERVICES.map(
  (_, service) => logLines.filter((line) => isSlow(service, line)).length,
);

export const ORDER_FILES = {
  'src/http/routes.ts':
    "import { placeOrder } from '../orders/place-order';\n\nexport const routes = { 'POST /orders': placeOrder };\n",
  'src/orders/place-order.ts':
    "import { enqueue } from '../queue/queue';\n\nexport const placeOrder = async (order: { id: string; mail: string }) => {\n  await enqueue('order-placed', order);\n\n  return { id: order.id };\n};\n",
  'src/queue/queue.ts':
    "import { JOBS } from './jobs';\n\nexport const enqueue = async (name: keyof typeof JOBS, data: { id: string; mail: string }) => JOBS[name](data);\n",
  'src/queue/jobs.ts':
    "import { sendReceipt } from '../mail/receipt';\nimport { withRetries } from './retries';\n\nexport const JOBS = { 'order-placed': withRetries(sendReceipt) };\n",
  'src/queue/retries.ts':
    'const ATTEMPTS = 5;\n\nexport const withRetries =\n  <T>(job: (data: T) => Promise<void>) =>\n  async (data: T) => {\n    for (let attempt = 1; ; attempt += 1) {\n      try {\n        return await job(data);\n      } catch (error) {\n        if (attempt === ATTEMPTS) throw error;\n      }\n    }\n  };\n',
  'src/mail/receipt.ts':
    "import { deliver } from './deliver';\n\nexport const sendReceipt = async ({ id, mail }: { id: string; mail: string }) =>\n  deliver(mail, `Your order ${id}`);\n".replaceAll(
      '\\`',
      '`',
    ),
  'src/mail/deliver.ts':
    'export const deliver = async (to: string, subject: string) => {\n  console.log(to, subject);\n};\n',
};

export const PAGING_FILES = {
  'src/paging.ts':
    'export const pageOf = <T>(items: readonly T[], page: number, size: number) =>\n  items.slice(page * size, page * size + size);\n\nexport const pageCount = (items: number, size: number) => Math.floor(items / size);\n',
  'src/paging.test.ts': `import { expect, test } from 'bun:test';
import { pageCount, pageOf } from './paging';

test('the first page is page 1', () => {
  expect(pageOf(['a', 'b', 'c'], 1, 2)).toEqual(['a', 'b']);
  expect(pageOf(['a', 'b', 'c'], 2, 2)).toEqual(['c']);
});

test('a half full page counts', () => {
  expect(pageCount(3, 2)).toBe(2);
});
`,
};

const PORTS = [4100, 4101, 4102, 4103, 4107, 4105, 4106, 4107, 4108, 4109];

export const CONFIG_FILES = Object.fromEntries(
  PORTS.map((port, index) => [
    `services/service-${index + 1}/config.json`,
    `${JSON.stringify({ name: `service-${index + 1}`, http: { port, host: '0.0.0.0' }, retries: 3 }, null, 2)}\n`,
  ]),
);
