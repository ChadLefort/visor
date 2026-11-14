import { expect, test } from 'bun:test';

import { permissionPattern, visorOrigin } from './origins';
import { PickerResultSchema, PopupRequestSchema, PopupResponseSchema } from './protocol';

test('Visor origin scope allows HTTPS and loopback HTTP only', () => {
  for (const origin of [
    'https://pi.example',
    'http://localhost:3141',
    'http://127.0.0.2:3141',
    'http://[::1]:3141',
  ]) {
    expect(visorOrigin(origin)).toBe(origin);
    expect(PopupRequestSchema.safeParse({ action: 'discover', origin }).success).toBe(true);
  }

  for (const origin of [
    'http://pi.example',
    'https://user:password@pi.example',
    'file:///tmp/pi',
    'https://pi.example/path',
    'https://pi.example/',
    'https://pi.example?token=secret',
    'https://pi.example#secret',
    'https://*.example',
    'http://localhost.evil.test',
  ]) {
    expect(() => visorOrigin(origin)).toThrow();
    expect(PopupRequestSchema.safeParse({ action: 'discover', origin }).success).toBe(false);
  }
});

test('host permission patterns omit ports without widening to other hosts', () => {
  expect(permissionPattern('http://localhost:3141')).toBe('http://localhost/*');
  expect(permissionPattern('http://[::1]:3141')).toBe('http://[::1]/*');
  expect(permissionPattern('https://pi.example:9443')).toBe('https://pi.example/*');
});

test('popup commands reject malformed IDs and extra fields', () => {
  for (const request of [
    { action: 'status', tabId: -1 },
    { action: 'capture', tabId: 1.5 },
    { action: 'status', tabId: '1' },
    { action: 'status', tabId: 1, origin: 'https://evil.test' },
    { action: 'connect', tabId: 1, visorTabId: 2, origin: 'https://pi.test', key: '' },
  ]) {
    expect(PopupRequestSchema.safeParse(request).success).toBe(false);
  }
});

test('pairing commands and replies expose metadata, not capabilities', () => {
  expect(
    PopupRequestSchema.safeParse({ action: 'pair', code: 'visor-extension:code' }).success,
  ).toBe(true);
  expect(PopupRequestSchema.safeParse({ action: 'pair-status' }).success).toBe(true);
  expect(PopupRequestSchema.safeParse({ action: 'forget' }).success).toBe(true);
  expect(
    PopupRequestSchema.safeParse({
      action: 'connect',
      tabId: 1,
      origin: 'http://localhost:3141',
      key: 'chat:1',
      receiverId: crypto.randomUUID(),
    }).success,
  ).toBe(true);

  const pairing = { id: crypto.randomUUID(), origin: 'http://localhost:3141', name: 'Local Visor' };

  expect(PopupResponseSchema.safeParse({ ok: true, pairing }).success).toBe(true);
  expect(
    PopupResponseSchema.safeParse({ ok: true, pairing: { ...pairing, token: 'secret' } }).success,
  ).toBe(false);
});

test('picker results enforce limits and exclude framework source information', () => {
  const result = {
    viewport: { width: 800, height: 600, scrollX: 0, scrollY: 0 },
    box: { x: 0, y: 0, width: 10, height: 10 },
    element: { selector: 'div', html: '<div></div>', text: '', styles: {} },
  };

  const message = { action: 'pick-result', nonce: crypto.randomUUID(), result };

  expect(PickerResultSchema.safeParse(message).success).toBe(true);

  for (const element of [
    { ...result.element, html: 'x'.repeat(1501) },
    { ...result.element, text: 'x'.repeat(201) },
    { ...result.element, selector: 'x'.repeat(2001) },
    { ...result.element, styles: { color: 'x'.repeat(257) } },
    {
      ...result.element,
      styles: Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`prop${i}`, 'x'])),
    },
    { ...result.element, source: { framework: 'React', components: ['Private'] } },
  ]) {
    expect(
      PickerResultSchema.safeParse({ ...message, result: { ...result, element } }).success,
    ).toBe(false);
  }
});
