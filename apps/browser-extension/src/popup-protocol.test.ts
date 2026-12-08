import { expect, test } from 'bun:test';

import { HOST_PERMISSIONS, permissionPattern, visorOrigin } from './origins';
import { PopupRequestSchema, PopupResponseSchema } from './popup-protocol';

test('Visor origin scope allows HTTPS and loopback HTTP that Chrome can grant', () => {
  for (const origin of [
    'https://pi.example',
    'https://visor-tower.local:8443',
    'http://localhost:3141',
    'http://127.0.0.1:3141',
    'http://[::1]:3141',
  ]) {
    const pattern = permissionPattern(origin);

    expect(visorOrigin(origin)).toBe(origin);
    expect(PopupRequestSchema.safeParse({ action: 'discover', origin }).success).toBe(true);
    expect(HOST_PERMISSIONS).toContain(pattern.startsWith('https://') ? 'https://*/*' : pattern);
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
    'http://127.0.0.2:3141',
    'http://visor.localhost:3141',
    'http://visor-tower.local:3141',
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
    }).success,
  ).toBe(true);

  const pairing = { id: crypto.randomUUID(), origin: 'http://localhost:3141', name: 'Local Visor' };

  expect(PopupResponseSchema.safeParse({ ok: true, pairing }).success).toBe(true);
  expect(
    PopupResponseSchema.safeParse({ ok: true, pairing: { ...pairing, token: 'secret' } }).success,
  ).toBe(false);
});
