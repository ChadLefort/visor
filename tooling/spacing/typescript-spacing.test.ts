import { afterAll, expect, it } from 'bun:test';

import { API } from 'typescript/async';

import { addStatementSpacing } from './typescript-spacing';

const api = new API();

afterAll(() => api.close());

const space = (text: string, fileName?: string) => addStatementSpacing(api, text, fileName);

it('separates const declarations, control flow and returns', async () => {
  const before = `const run = (value: number) => {
  const first = value;
  const second = first + 1;
  if (
    second > 0 &&
    first > 0
  ) {
    work();
    return second;
  }
  work();
  return first;
};
`;

  const after = `const run = (value: number) => {
  const first = value;
  const second = first + 1;

  if (
    second > 0 &&
    first > 0
  ) {
    work();

    return second;
  }

  work();

  return first;
};
`;

  expect(await space(before)).toBe(after);
  expect(await space(after)).toBe(after);
});

it('groups single-line variable declarations regardless of awaited initializers', async () => {
  const before = `const input = createInput();
const first = await load(input);
const second = (await load(first)) as Result;
let value = await load(second);
var label = value.label;
const callback = async () => await load();
`;

  expect(await space(before)).toBe(before);
});

it('separates const declarations from preceding ordinary and awaited calls', async () => {
  const before = `const run = async () => {
  save();
  const first = read();
  const second = first.value;
  await save(second);
  // read the saved value
  const third = read();
};
`;

  const after = `const run = async () => {
  save();

  const first = read();
  const second = first.value;

  await save(second);

  // read the saved value
  const third = read();
};
`;

  expect(await space(before)).toBe(after);
  expect(await space(after)).toBe(after);
});

it('separates multiline const declarations above and below using their actual source lines', async () => {
  const before = `const input = createInput();
const options = {
  input,
};
const first = await load(options);
const second = await load(first);
const wrapped = (
  await load(second)
) as Result;
let result = wrapped;
let label = result.label;
`;

  const after = `const input = createInput();

const options = {
  input,
};

const first = await load(options);
const second = await load(first);

const wrapped = (
  await load(second)
) as Result;

let result = wrapped;
let label = result.label;
`;

  expect(await space(before)).toBe(after);
  expect(await space(after)).toBe(after);
});

it('keeps awaited declaration comments, literal contents, JSX and concise functions intact', async () => {
  const before = `const text = 'const result = await load();'; // trailing
// response details
/* keep together */
const response = await load(\`first
const value = await other();
last\`);
const View = () => <div>const value = await load();</div>;
const concise = async () => await load();
const compact = async () => { const request = load(); const response = await request; };
const single = async () => {
  const response = await load();
};
`;

  const after = before
    .replace('// trailing\n', '// trailing\n\n')
    .replaceAll(/\n(?=const (?:View|single) =)/g, '\n\n');

  expect(await space(before, 'source.tsx')).toBe(after);
  expect(await space(after, 'source.tsx')).toBe(after);
});

it('separates types and interfaces, including consecutive types and nested declarations', async () => {
  const before = `type First = { id: string };
interface Second { id: string }
type Third = First & Second;
const run = () => {
  type Local = Third;
  interface Result { value: Local }
  const result: Result = { value: { id: 'id' } };
  return result;
};
`;

  const after = `type First = { id: string };

interface Second { id: string }

type Third = First & Second;

const run = () => {
  type Local = Third;

  interface Result { value: Local }

  const result: Result = { value: { id: 'id' } };

  return result;
};
`;

  expect(await space(before)).toBe(after);
});

it('keeps leading and trailing comments attached without changing their contents', async () => {
  const before = `const run = () => {
  const value = 1; // trailing value
  // return the value
  /* keep this block
     together */
  return value;
};
`;

  const after = before.replace('// trailing value\n', '// trailing value\n\n');

  expect(await space(before)).toBe(after);
  expect(await space(after)).toBe(after);
  expect(await space('const a = 1; /* trailing\n comment */\nwork();')).toBe(
    'const a = 1; /* trailing\n comment */\n\nwork();',
  );

  const sharedLine = 'const a = 1; /* trailing\n comment */ work();';

  expect(await space(sharedLine)).toBe(sharedLine);
  expect(await space('const a = 1;\n/* leading */ work();')).toBe(
    'const a = 1;\n\n/* leading */ work();',
  );
});

it('preserves strings, templates, regexes, JSX, directives and import groups', async () => {
  const before = `"use strict";
import { value } from 'module';
import type { Props } from 'types';

const text = "if (value) { return value; }";
const template = \`first
return value;
\${value ? 'yes' : 'no'}
last\`;
const regex = /if\\s+return/g;
const View = () => {
  const label = template;
  return <div title={text}>literal
return value;
<span>{label}</span></div>;
};
`;

  const after = before
    .replaceAll(/\n(?=const (?:template|regex|View) =)/g, '\n\n')
    .replace('  const label = template;\n', '  const label = template;\n\n');

  expect(await space(before, 'source.tsx')).toBe(after);
  expect(await space(after, 'source.tsx')).toBe(after);
});

it('does not expand concise expressions, one-statement functions or same-line statements', async () => {
  const before = `const expression = () => 1;
const single = () => { return 1; };
const multiline = () => {
  return 1;
};
const compact = () => { const value = 1; return value; };
`;

  expect(await space(before)).toBe(
    before.replaceAll(/\n(?=const (?:multiline|compact) =)/g, '\n\n'),
  );
});

it('handles switch clauses, loops, try blocks and CRLF without adding repeated blank lines', async () => {
  const before = `const run = () => {
  work();
  for (const item of items) {
    work(item);
  }
  try {
    work();
  } catch {
    recover();
  }
  switch (value) {
    case 1:
      const result = work();
      return result;
    default:
      work();
      return 0;
  }
};
`.replaceAll('\n', '\r\n');

  const after = await space(before);

  expect(after).toContain('work();\r\n\r\n  for');
  expect(after).toContain('  }\r\n\r\n  try');
  expect(after).toContain('  }\r\n\r\n  switch');
  expect(after).toContain('work();\r\n\r\n      return');
  expect(after.replaceAll('\r\n', '')).not.toContain('\n');
  expect(await space(after)).toBe(after);
});
