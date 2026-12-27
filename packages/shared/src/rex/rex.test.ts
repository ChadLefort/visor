import { expect, test } from 'bun:test';

import { RexActionSchema } from './rex';
import { sent } from './rex-actions.fixtures.json';

test.each(sent.map((body) => [JSON.stringify(body), body]))(
  'keeps all the phone sends in %s',
  (_, body) => {
    const parsed: unknown = RexActionSchema.parse(body);

    expect(parsed).toEqual(body);
  },
);
