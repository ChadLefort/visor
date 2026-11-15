import { expect, test } from 'bun:test';

import { failureMessage, ghFailure } from './failures';

// Visor stops gh after its deadline, which no test should wait out.
test('gh stopped for taking too long says GitHub was slow, not to check the sign-in', () => {
  const failure = ghFailure({ code: 143, signal: 'SIGTERM', overLimit: false, stderr: '' });

  expect(failureMessage(failure)).toBe("GitHub didn't answer in time. Try again.");
});
