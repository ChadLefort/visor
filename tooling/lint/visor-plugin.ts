type Node = {
  type: string;
  name?: string;
  value?: unknown;
  computed?: boolean;
  object?: Node;
  property?: Node;
  callee?: Node;
  arguments?: Node[];
  params?: Node[];
  body?: Node | Node[];
  expression?: Node;
  elements?: readonly (Node | null)[];
  expressions?: readonly unknown[];
  right?: Node;
  argument?: Node | null;
  source?: Node;
  specifiers?: Node[];
  imported?: Node;
  local?: Node;
};

type PropertyNode = Node & { key: Node; value: Node };

type Comment = { value: string; loc: unknown };

type Context<MessageId extends string> = {
  sourceCode: { getAllComments: () => Comment[] };
  report: (problem: { messageId: MessageId } & ({ node: Node } | { loc: unknown })) => void;
};

const TEST_SLEEPS = 'visor/test-sleeps';

const TIMER_PROMISES = new Set(['timers/promises', 'node:timers/promises']);

const TIMER_HOSTS = new Set(['window', 'globalThis', 'self']);

const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression']);

const DISABLE = /^\s*(?:oxlint|eslint)-disable(?:-next-line|-line)?\s(.*)$/s;

const REASON = /\s--\s*\S/;

const isName = (node: Node | null | undefined, name: string) =>
  node?.type === 'Identifier' && node.name === name;

const isMember = (node: Node | undefined, isObject: (object?: Node) => boolean, name: string) =>
  node?.type === 'MemberExpression' &&
  !node.computed &&
  isObject(node.object) &&
  isName(node.property, name);

const nameIn = (names: ReadonlySet<string>) => (node?: Node) =>
  node?.type === 'Identifier' && names.has(node.name ?? '');

const unwrapped = (node: Node): Node =>
  (node.type === 'TSAsExpression' || node.type === 'TSSatisfiesExpression') && node.expression
    ? unwrapped(node.expression)
    : node;

const isStringLiteral = (node: Node | null | undefined) =>
  (node?.type === 'Literal' && typeof node.value === 'string') ||
  (node?.type === 'TemplateLiteral' && node.expressions?.length === 0);

const isQueryKeyName = ({ key, computed }: PropertyNode) =>
  !computed && (isName(key, 'queryKey') || (key.type === 'Literal' && key.value === 'queryKey'));

const noInlineQueryKeys = {
  meta: {
    type: 'problem',
    messages: {
      inline:
        'Query key written inline. Import its key constant or builder from apps/app/src/web/data/query-keys.ts or the feature that owns it, adding one if none exists, so every query and invalidation names the same key.',
    },
  },
  create: (context: Context<'inline'>) => ({
    Property: (property: PropertyNode) => {
      const key = unwrapped(property.value);

      if (
        isQueryKeyName(property) &&
        key.type === 'ArrayExpression' &&
        isStringLiteral(key.elements?.[0])
      ) {
        context.report({ node: key, messageId: 'inline' });
      }
    },
  }),
};

const statementsOf = ({ body }: Node) => {
  if (!body || Array.isArray(body)) return [];

  if (body.type !== 'BlockStatement' || !Array.isArray(body.body)) return [body];

  return body.body.flatMap((statement) =>
    statement.type === 'ExpressionStatement' && statement.expression ? [statement.expression] : [],
  );
};

const callsBare = (node: Node | undefined, resolve: string) =>
  node?.type === 'CallExpression' && isName(node.callee, resolve) && node.arguments?.length === 0;

const settles = (callback: Node | undefined, resolve: string) => {
  if (isName(callback, resolve)) return true;

  if (!callback || !FUNCTIONS.has(callback.type) || callback.params?.length) return false;

  const statements = statementsOf(callback);

  return statements.length === 1 && callsBare(statements[0], resolve);
};

const resolvesLater = (node: Node | undefined, resolve: string) => {
  const call = node?.type === 'AssignmentExpression' ? node.right : node;

  return (
    call?.type === 'CallExpression' &&
    (isName(call.callee, 'setTimeout') ||
      isMember(call.callee, nameIn(TIMER_HOSTS), 'setTimeout')) &&
    settles(call.arguments?.[0], resolve)
  );
};

const isTimerPromise = (node: Node) => {
  const [executor] = node.arguments ?? [];
  const [resolve] = executor?.params ?? [];

  return (
    node.type === 'NewExpression' &&
    isName(node.callee, 'Promise') &&
    executor !== undefined &&
    FUNCTIONS.has(executor.type) &&
    resolve?.type === 'Identifier' &&
    statementsOf(executor).some((statement) => resolvesLater(statement, resolve.name ?? ''))
  );
};

const bareDisables = (comments: readonly Comment[]) =>
  comments.filter(({ value }) => {
    const [, rest = ''] = DISABLE.exec(value) ?? [];
    const [rules = ''] = rest.split(' --');

    return rules.split(/[\s,]+/).includes(TEST_SLEEPS) && !REASON.test(value);
  });

const testSleeps = {
  meta: {
    type: 'problem',
    messages: {
      wait: `A test must not wait a fixed time. Await the event it needs, poll with eventually, or use fake timers (vi.useFakeTimers, page.clock). A real wait takes a ${TEST_SLEEPS} disable with a reason.`,
      reason: `A ${TEST_SLEEPS} disable needs a reason after " -- ": what the test waits out that no event or fake clock stands in for.`,
    },
  },
  create: (context: Context<'wait' | 'reason'>) => {
    const timerCalls = new Set<string>();
    const timerModules = new Set<string>();

    const isSleep = (node: Node) =>
      node.type === 'CallExpression' &&
      (isMember(node.callee, (object) => isName(object, 'Bun'), 'sleep') ||
        isName(node.callee, 'sleep') ||
        nameIn(timerCalls)(node.callee) ||
        isMember(node.callee, nameIn(timerModules), 'setTimeout'));

    const check = (node: Node | null | undefined) => {
      if (node && (isSleep(node) || isTimerPromise(node))) {
        context.report({ node, messageId: 'wait' });
      }
    };

    return {
      Program: () => {
        for (const { loc } of bareDisables(context.sourceCode.getAllComments())) {
          context.report({ loc, messageId: 'reason' });
        }
      },
      ImportDeclaration: (node: Node) => {
        if (!TIMER_PROMISES.has(String(node.source?.value))) return;

        for (const specifier of node.specifiers ?? []) {
          const local = specifier.local?.name ?? '';

          if (specifier.type !== 'ImportSpecifier') timerModules.add(local);
          else if (isName(specifier.imported, 'setTimeout')) timerCalls.add(local);
        }
      },
      AwaitExpression: (node: Node) => check(node.argument),
      ReturnStatement: (node: Node) => check(node.argument),
      ArrowFunctionExpression: (node: Node) => {
        if (!Array.isArray(node.body) && node.body?.type !== 'BlockStatement') check(node.body);
      },
    };
  },
};

export default {
  meta: { name: 'visor' },
  rules: { 'no-inline-query-keys': noInlineQueryKeys, 'test-sleeps': testSleeps },
};
