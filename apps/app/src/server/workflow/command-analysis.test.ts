import { expect, test } from 'bun:test';

import { pushesCode } from './command-analysis';

test.each(['git push', 'gh stack submit', 'gh stack sync', 'source $f', 'git $verb'])(
  'recognizes possible pushes in %s',
  (script) => {
    expect(pushesCode(script)).toBe(true);
  },
);
