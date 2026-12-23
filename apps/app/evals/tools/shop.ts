export const SHOP_CODE =
  'export const price = (cents: number, qty: number) => cents * qty;\n\nexport const share = (total: number, people: number) => total / people;\n';

export const SHOP_TEST = `import { expect, test } from 'bun:test';
import { price } from './a';

test('price', () => {
  expect(price(100, 2)).toBe(200);
});
`;

export const SHOP_FILES = {
  'src/a.ts': SHOP_CODE,
  'src/a.test.ts': SHOP_TEST,
  'AGENTS.md': 'Prices are in cents. Run `bun test`.\n',
};

const pageCode = (index: number) =>
  [
    "import { formatMoney } from '../money';",
    '',
    ...Array.from({ length: 14 }, (_, line) => `const line${line} = ${line};`),
    '',
    `export const total${index} = formatMoney(${index * 100});`,
    '',
  ].join('\n');

export const SHOP_PAGES = Object.fromEntries(
  Array.from({ length: 12 }, (_, index) => [`src/pages/page-${index}.ts`, pageCode(index)]),
);
