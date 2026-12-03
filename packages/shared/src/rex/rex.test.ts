import { expect, test } from 'bun:test';

import { RexActionSchema } from './rex';
import { sent } from './rex-actions.fixtures.json';

// The bodies the iPhone's RexAction encodes, which its tests check against this file.
test.each(sent.map((body) => [JSON.stringify(body), body]))(
  'keeps all the phone sends in %s',
  (_, body) => {
    const parsed: unknown = RexActionSchema.parse(body);

    expect(parsed).toEqual(body);
  },
);
