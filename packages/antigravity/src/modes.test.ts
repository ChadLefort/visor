import { expect, it } from 'bun:test';

import { accessLabel, pickAccessMode } from './modes';

const modes = (...ids: string[]) => ids.map((id) => ({ id, name: id }));

it('prefers the chat own mode, else the most permissive one the session offers', () => {
  expect(pickAccessMode(modes('default', 'auto', 'yolo'), 'auto')).toBe('auto');
  expect(pickAccessMode(modes('default', 'auto', 'yolo'), undefined)).toBe('yolo');
  expect(pickAccessMode(modes('default', 'auto'), 'yolo')).toBe('auto');
  expect(pickAccessMode(modes('default'), undefined)).toBe('default');
  expect(pickAccessMode([], 'yolo')).toBeUndefined();
});

it('calls Turbo Full access and keeps the other names', () => {
  expect(accessLabel({ id: 'yolo', name: 'Turbo' })).toBe('Full access');
  expect(accessLabel({ id: 'x', name: 'Turbo' })).toBe('Full access');
  expect(accessLabel({ id: 'auto', name: 'Auto' })).toBe('Auto');
});
