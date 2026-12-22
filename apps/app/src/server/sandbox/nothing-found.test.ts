import { expect, it } from 'bun:test';

import { asAnswer } from './nothing-found';

const failed = (exitCode: number, output = '') => ({
  isError: true,
  structuredOutput: { output, truncated: false, exitCode },
  diagnostics: [
    {
      severity: 'error' as const,
      code: 'exit_code',
      message: `Command exited with code ${exitCode}`,
    },
  ],
});

const answers = (command: string, result = failed(1)) => !asAnswer(command, result).isError;

it('takes a search with no match, a difference or a false test as an answer', () => {
  expect(asAnswer('rg -n createSession src', failed(1))).toMatchObject({
    isError: false,
    structuredOutput: { exitCode: 1 },
    diagnostics: [{ message: 'Exit code 1: rg found nothing.' }],
  });
  expect(answers('cd apps/app && echo routes && grep -r route src')).toBe(true);
  expect(answers('ls src; cat a.txt | grep -i todo')).toBe(true);
  expect(answers('diff a.txt b.txt')).toBe(true);
  expect(answers('[ -f package.json ]')).toBe(true);
});

it('leaves a failure that could be another command’s, or a broken search, as an error', () => {
  expect(answers('bun test && grep -r route src')).toBe(false);
  expect(answers('grep -r route src || exit 1')).toBe(false);
  expect(answers('grep route src; bun test')).toBe(false);
  expect(answers('set -o pipefail; bun test | grep fail')).toBe(false);
  expect(answers('set -e; bun run build; grep -r route dist')).toBe(false);
  expect(answers('bun test || exit 1; rg route src')).toBe(false);
  expect(answers('(bun test) || { echo broken; exit; }\nrg route src')).toBe(false);
  expect(answers('! grep route src')).toBe(false);
  expect(
    answers(
      'cd nowhere && grep route src',
      failed(1, 'bash: line 1: cd: nowhere: No such file or directory'),
    ),
  ).toBe(false);
  expect(answers('grep route nowhere', failed(2))).toBe(false);
});
