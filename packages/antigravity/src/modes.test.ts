import { expect, it } from 'bun:test';

import { accessLabel, pickAccessMode } from './modes';

// What agy 1.5.2 advertises.
const AGY = [
  { id: 'default', name: 'Default' },
  { id: 'auto_edit', name: 'Auto Edit' },
  { id: 'yolo', name: 'YOLO' },
];

it('prefers the chat own mode, else the most permissive one the session offers', () => {
  expect(pickAccessMode(AGY, 'auto_edit')).toBe('auto_edit');
  expect(pickAccessMode(AGY, undefined)).toBe('yolo');
  expect(pickAccessMode(AGY.slice(0, 2), 'yolo')).toBe('auto_edit');
  expect(pickAccessMode(AGY.slice(0, 1), undefined)).toBe('default');
  expect(pickAccessMode([], 'yolo')).toBeUndefined();
});

it('calls the mode with no prompts Full access and keeps the other names', () => {
  expect(accessLabel({ id: 'yolo', name: 'YOLO' })).toBe('Full access');
  expect(accessLabel({ id: 'turbo', name: 'Turbo' })).toBe('Full access');
  expect(accessLabel({ id: 'auto_edit', name: 'Auto Edit' })).toBe('Auto Edit');
});
