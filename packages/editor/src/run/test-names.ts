/** A test's name as far as the source says it: `*` parts stand for what's only known when it runs. */
export type TestName = { parts: readonly string[]; group: boolean };

export type TestLanguage = 'js' | 'rust' | 'python' | 'go';

/** The language of a file's tests, if it's one Visor knows how to run. */
export const testLanguage = (path: string): TestLanguage | undefined => {
  if (/\.[cm]?[jt]sx?$/.test(path)) return 'js';

  if (path.endsWith('.rs')) return 'rust';

  if (path.endsWith('.py')) return 'python';

  return path.endsWith('.go') ? 'go' : undefined;
};

/** Whether a whole file can be asked for its tests. Rust keeps tests in any file. */
export const isTestFile = (path: string) => {
  const name = path.split('/').at(-1) ?? path;

  switch (testLanguage(path)) {
    case 'js':
      return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(name) || path.includes('__tests__/');
    case 'python':
      return /^test_.*\.py$|_test\.py$/.test(name);
    case 'go':
      return name.endsWith('_test.go');
    case 'rust':
      return true;
    default:
      return false;
  }
};

const JS_CALL =
  /^\s*(it|test|describe|bench|suite)(?:\.(?!each\b)\w+)*(\.each(?:\s*\(.*\)\s*|\s*`.*`\s*))?\s*\(\s*(?:(['"`])((?:\\.|(?!\3).)*)\3)?/;

const ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r' };

// `${value}` and an `.each` table's `%s` or `$name` are only known when it runs.
const holesIn = (quote: string, each: boolean) => {
  if (each) return /(\$\{[^}]*\}|%[a-zA-Z#%]|\$[\w.]+)/;

  return quote === '`' ? /(\$\{[^}]*\})/ : /(?!)/;
};

const jsNameParts = (raw: string, quote: string, each: boolean) =>
  raw
    .split(holesIn(quote, each))
    .map((part, index) =>
      index % 2 ? '*' : part.replaceAll(/\\(.)/g, (_all, next: string) => ESCAPES[next] ?? next),
    )
    .filter(Boolean);

const jsCallAt = (lines: readonly string[], at: number): TestName | undefined => {
  const match = JS_CALL.exec(lines[at] ?? '');

  if (!match) return undefined;

  const [, callee, each, quote, raw] = match;

  // Prettier puts a long name on the line after the call's bracket.
  const next = quote ? undefined : /^\s*(['"`])((?:\\.|(?!\1).)*)\1\s*,/.exec(lines[at + 1] ?? '');
  const text = raw ?? next?.[2];

  if (text === undefined) return undefined;

  return {
    parts: jsNameParts(text, quote ?? next?.[1] ?? '', Boolean(each)),
    group: callee === 'describe' || callee === 'suite',
  };
};

const rustTestAt = (lines: readonly string[], at: number): TestName | undefined => {
  const name = /^\s*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/.exec(lines[at] ?? '')?.[1];

  if (!name) return undefined;

  for (let above = at - 1; above >= 0 && /^\s*(?:#\[|\/\/)/.test(lines[above] ?? ''); above -= 1)
    if (/#\[(?:\w+::)*test\b/.test(lines[above] ?? '')) return { parts: [name], group: false };

  return undefined;
};

const pythonTestAt = (lines: readonly string[], at: number): TestName | undefined => {
  const line = lines[at] ?? '';
  const test = /^\s*(?:async\s+)?def\s+(test\w*)/.exec(line)?.[1];

  if (test) return { parts: [test], group: false };

  const group = /^\s*class\s+(Test\w*)/.exec(line)?.[1];

  return group ? { parts: [group], group: true } : undefined;
};

const goTestAt = (lines: readonly string[], at: number): TestName | undefined => {
  const name = /^func\s+(Test\w*)\s*\(/.exec(lines[at] ?? '')?.[1];

  return name ? { parts: [name], group: false } : undefined;
};

const FINDERS = { js: jsCallAt, rust: rustTestAt, python: pythonTestAt, go: goTestAt };

const indentOf = (line: string) => /^\s*/.exec(line)?.[0].length ?? 0;

// How far in the cursor counts as being: a line that closes a block is still inside it, and a blank
// line goes by what comes next.
const depthAt = (lines: readonly string[], line: number) => {
  let at = line;

  while (at < lines.length - 1 && !lines[at]?.trim()) at += 1;

  const text = lines[at] ?? '';

  return indentOf(text) + (/^\s*[)}\]]/.test(text) ? 1 : 0);
};

/**
 * The tests around a zero-based line, outermost first, going by indentation: what opens further out
 * than the cursor holds it, and a test closed before it doesn't. Formatted code is all it needs, and
 * a miss only runs a little more or says there's no test here.
 */
export const testsAround = (language: TestLanguage, text: string, line: number): TestName[] => {
  const lines = text.split('\n');
  const find = FINDERS[language];
  const found: TestName[] = [];
  const here = find(lines, line);

  if (here) found.push(here);

  let depth = here ? indentOf(lines[line] ?? '') : depthAt(lines, line);

  for (let at = line - 1; at >= 0 && depth > 0; at -= 1) {
    const source = lines[at] ?? '';

    if (!source.trim() || indentOf(source) >= depth) continue;

    depth = indentOf(source);

    const test = find(lines, at);

    if (test) found.unshift(test);
  }

  return found;
};
