import { expect, it } from 'bun:test';

import { SettingsValuesSchema } from './settings';

it('rejects malformed bind hostnames at the browser boundary too', () => {
  expect(SettingsValuesSchema.shape.host.safeParse('backend-').success).toBe(false);
  expect(SettingsValuesSchema.shape.host.safeParse('backend.local').success).toBe(true);
  expect(SettingsValuesSchema.shape.host.safeParse('::1').success).toBe(true);
});
