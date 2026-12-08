import { expect, it } from 'bun:test';

import { getReleaseViewerKeyAction } from '@visor/cli-shared/views/packages/release-logic';
import type { ReleaseViewerKeyAction } from '@visor/cli-shared/views/packages/release-logic';

it.each<[string, ReleaseViewerKeyAction]>([
  ['l', 'continue'],
  ['return', 'continue'],
  ['o', 'open'],
  ['h', 'back'],
  ['q', 'back'],
  ['escape', 'back'],
  ['x', null],
])('the release viewer reads %s as %s', (key, action) => {
  expect(getReleaseViewerKeyAction(key)).toBe(action);
});
