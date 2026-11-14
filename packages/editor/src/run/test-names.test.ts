import { expect, test } from 'bun:test';

import { isTestFile, testLanguage, testsAround } from './test-names';

const names = (language: Parameters<typeof testsAround>[0], text: string, line: number) =>
  testsAround(language, text, line).map(({ parts, group }) => [parts.join(''), group]);

const JS = `import { describe, it } from 'bun:test';

describe('outer', () => {
  it('first', () => {
    expect(1).toBe(1);
  });

  describe("inner", () => {
    test('second\\'s', async () => {
      await thing();
    });
  });

  // Between tests.
});

it('alone', () => expect(1).toBe(1));
`;

test('it finds what holds the cursor, outermost first', () => {
  expect(names('js', JS, 4)).toEqual([
    ['outer', true],
    ['first', false],
  ]);
  expect(names('js', JS, 9)).toEqual([
    ['outer', true],
    ['inner', true],
    ["second's", false],
  ]);
});

test('the line that opens a test, or closes it, counts as inside', () => {
  expect(names('js', JS, 3).at(-1)).toEqual(['first', false]);
  expect(names('js', JS, 5).at(-1)).toEqual(['first', false]);
});

test('between tests it only finds the group, and outside anything there is nothing', () => {
  expect(names('js', JS, 6)).toEqual([['outer', true]]);
  expect(names('js', JS, 13)).toEqual([['outer', true]]);
  expect(names('js', JS, 0)).toEqual([]);
  expect(names('js', JS, 15)).toEqual([]);
});

test('a test on one line is found from that line', () => {
  expect(names('js', JS, 16)).toEqual([['alone', false]]);
});

test('what only the run knows is left as a hole', () => {
  const parts = (text: string) => testsAround('js', text, 0)[0]?.parts;

  expect(parts('it(`adds ${one} and ${two}`, () => {')).toEqual(['adds ', '*', ' and ', '*']);
  expect(parts("it.each([1, 2])('takes %s away', () => {")).toEqual(['takes ', '*', ' away']);
  expect(parts("it('costs $5 %s', () => {")).toEqual(['costs $5 %s']);
});

test('a long name on the next line is still found, and so is .only', () => {
  expect(names('js', "test(\n  'a long one',\n  () => {\n    run();\n", 3)).toEqual([
    ['a long one', false],
  ]);
  expect(names('js', "it.only('just this', () => {", 0)).toEqual([['just this', false]]);
});

test('a call that only looks like one, with no name, is no test', () => {
  expect(names('js', 'it(name, () => {\n  run();\n', 1)).toEqual([]);
  expect(names('js', 'item("x", () => {', 0)).toEqual([]);
});

test('Rust takes what #[test] marks, async ones and helpers aside', () => {
  const rust = `mod tests {
    #[test]
    fn adds() {
        check();
    }

    fn helper() {
        check();
    }

    #[tokio::test]
    // Waits for it.
    async fn waits() {}
}
`;

  expect(names('rust', rust, 3)).toEqual([['adds', false]]);
  expect(names('rust', rust, 7)).toEqual([]);
  expect(names('rust', rust, 12)).toEqual([['waits', false]]);
});

test('Python takes test functions and the classes around them', () => {
  const python = `class TestThing:
    def test_one(self):
        check()

    def helper(self):
        check()

async def test_two():
    check()
`;

  expect(names('python', python, 2)).toEqual([
    ['TestThing', true],
    ['test_one', false],
  ]);
  expect(names('python', python, 5)).toEqual([['TestThing', true]]);
  expect(names('python', python, 8)).toEqual([['test_two', false]]);
});

test('Go takes Test functions', () => {
  expect(names('go', 'func TestThing(t *testing.T) {\n\tcheck()\n}\n', 1)).toEqual([
    ['TestThing', false],
  ]);
  expect(names('go', 'func helper() {\n\tcheck()\n}\n', 1)).toEqual([]);
});

test('the file says what language its tests are in and whether it has any', () => {
  expect(testLanguage('src/a.test.tsx')).toBe('js');
  expect(testLanguage('src/lib.rs')).toBe('rust');
  expect(testLanguage('README.md')).toBeUndefined();

  expect(isTestFile('src/a.test.ts')).toBe(true);
  expect(isTestFile('src/a.spec.mjs')).toBe(true);
  expect(isTestFile('src/__tests__/a.ts')).toBe(true);
  expect(isTestFile('src/a.ts')).toBe(false);
  expect(isTestFile('tests/test_a.py')).toBe(true);
  expect(isTestFile('a_test.go')).toBe(true);
  expect(isTestFile('a.go')).toBe(false);
  expect(isTestFile('src/lib.rs')).toBe(true);
  expect(isTestFile('notes.md')).toBe(false);
});
