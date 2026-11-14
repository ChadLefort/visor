import { expect, it } from 'bun:test';

import { formatResetDate } from './formatting';
import { bankedResets } from './json';

it('reads the count and expiry out of the Codex banked resets line', () => {
  const expires = formatResetDate('2026-11-14T15:05:00Z');

  expect(bankedResets(`Banked: 2 (expires ${expires})`)).toEqual<unknown>({
    banked: { count: 2, expiresLabel: expires },
  });
  expect(bankedResets('Banked: 1')).toEqual<unknown>({ banked: { count: 1, expiresLabel: null } });
});

it('leaves out anything else a provider puts in its detail', () => {
  expect(bankedResets('Credits: 12')).toEqual({});
  expect(bankedResets(undefined)).toEqual({});
});
