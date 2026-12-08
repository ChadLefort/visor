import { expect, test } from 'bun:test';

import {
  capturePageUrl,
  decodeExtensionCode,
  encodeExtensionCode,
  ExtensionCaptureSchema,
  ExtensionClientOriginSchema,
  ExtensionConversationsSchema,
  ExtensionInboxSchema,
  ExtensionInstanceListSchema,
  ExtensionInstanceSchema,
  ExtensionInstancesSchema,
  ExtensionPickSchema,
  ExtensionReceiverSchema,
  MAX_EXTENSION_IMAGE,
} from './browser-extension';
import type { ExtensionInstance } from './browser-extension';

const pick = {
  kind: 'view' as const,
  url: 'https://fixture.test/page',
  title: 'Fixture',
  image:
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aPrsAAAAASUVORK5CYII=',
  size: { width: 800, height: 600 },
};

test('capture URLs exclude credentials, unsupported protocols and authentication parameters', () => {
  expect(capturePageUrl('https://fixture.test/page?code=private#token=private')).toBe(pick.url);
  expect(capturePageUrl('http://localhost:3000')).toBe('http://localhost:3000/');

  for (const url of [
    'https://owner:password@fixture.test/',
    'https://owner@fixture.test/',
    'file:///tmp/private',
    'data:text/html,private',
    'chrome://settings',
    'not a URL',
  ]) {
    expect(() => capturePageUrl(url)).toThrow();
  }

  for (const url of [
    `${pick.url}?code=private`,
    `${pick.url}#token=private`,
    'https://fixture.test',
    'https://owner@fixture.test/',
  ]) {
    expect(ExtensionPickSchema.safeParse({ ...pick, url }).success).toBe(false);
  }
});

test('capture payloads bound image size, dimensions and metadata', () => {
  expect(ExtensionPickSchema.safeParse(pick).success).toBe(true);

  for (const change of [
    { image: 'data:image/png;base64,' + pick.image },
    { image: 'iVBORw0KGgo<script>' },
    { image: 'iVBORw0KGgo' + 'A'.repeat(MAX_EXTENSION_IMAGE) },
    { title: 'x'.repeat(301) },
    { url: 'https://fixture.test/' + 'x'.repeat(8192) },
    { size: { width: 0, height: 600 } },
    { size: { width: 800, height: 16_385 } },
    { size: { width: Infinity, height: 600 } },
  ]) {
    expect(ExtensionPickSchema.safeParse({ ...pick, ...change }).success).toBe(false);
  }
});

test('element captures cannot include framework source data or mismatched kinds', () => {
  const element = { selector: 'button', html: '<button>Save</button>', text: 'Save', styles: {} };

  expect(ExtensionPickSchema.safeParse({ ...pick, kind: 'element', element }).success).toBe(true);
  expect(ExtensionPickSchema.safeParse({ ...pick, element }).success).toBe(false);
  expect(ExtensionPickSchema.safeParse({ ...pick, kind: 'element' }).success).toBe(false);
  expect(
    ExtensionPickSchema.safeParse({
      ...pick,
      kind: 'element',
      element: { ...element, source: { framework: 'React', components: ['Private'] } },
    }).success,
  ).toBe(false);
});

test('draft delivery requires stable UUIDs, a bounded key, and an explicit exact destination', () => {
  const capture = {
    id: crypto.randomUUID(),
    origin: 'https://pi.example',
    key: 'chat-1',
    pick,
  };

  expect(ExtensionCaptureSchema.safeParse(capture).success).toBe(true);

  for (const changed of [
    { id: 'not-a-uuid' },
    { receiverId: crypto.randomUUID() },
    { key: '' },
    { key: 'x'.repeat(201) },
    { origin: 'https://pi.example/path' },
    { origin: 'http://remote.example' },
    { action: 'send' },
    { token: 'private' },
    { pick: { ...pick, image: '' } },
  ]) {
    expect(ExtensionCaptureSchema.safeParse({ ...capture, ...changed }).success).toBe(false);
  }

  const { origin: _origin, ...delivery } = capture;

  expect(
    ExtensionInboxSchema.safeParse({ captures: Array.from({ length: 5 }, () => delivery) }).success,
  ).toBe(false);
});

test('instance discovery allows only bounded nonsecret display metadata', () => {
  const instance: ExtensionInstance = {
    name: 'Home',
    url: 'https://pi.example:9443',
    color: '#4ec9b0',
    icon: 'home',
    availability: 'available',
  };

  expect(ExtensionInstanceSchema.parse(instance)).toEqual(instance);
  expect(
    ExtensionInstancesSchema.safeParse(Array.from({ length: 22 }, () => instance)).success,
  ).toBe(false);

  for (const changed of [
    { token: 'private' },
    { settings: {} },
    { name: 'x'.repeat(41) },
    { url: 'https://owner:secret@pi.example' },
    { url: 'https://pi.example/?token=private' },
    { url: 'http://remote.example' },
    { url: 'https://' + 'x'.repeat(2048) },
    { color: 'url(https://tracker.example)' },
    { icon: 'https://tracker.example/icon.png' },
    { availability: 'maybe' },
  ]) {
    expect(ExtensionInstanceSchema.safeParse({ ...instance, ...changed }).success).toBe(false);
  }

  expect(
    ExtensionInstanceListSchema.safeParse({ instances: [instance], settings: {} }).success,
  ).toBe(false);
});

test('conversation discovery bounds titles, keys and total results', () => {
  const conversation = { key: 'chat-1', title: 'Fixture' };

  expect(
    ExtensionConversationsSchema.parse({
      conversations: [{ ...conversation, private: 'discarded' }],
    }),
  ).toEqual({ conversations: [conversation] });
  expect(
    ExtensionConversationsSchema.safeParse({ conversations: [{ key: '', title: 'Fixture' }] })
      .success,
  ).toBe(false);
  expect(
    ExtensionConversationsSchema.safeParse({
      conversations: Array.from({ length: 501 }, () => conversation),
    }).success,
  ).toBe(false);
  expect(ExtensionConversationsSchema.safeParse({ conversations: [], receivers: [] }).success).toBe(
    false,
  );
});

test('a desktop receiver names only its window and the conversation it shows, if any', () => {
  const receiver = { id: crypto.randomUUID(), key: 'chat-1' };

  expect(ExtensionReceiverSchema.parse(receiver)).toEqual(receiver);
  expect(ExtensionReceiverSchema.parse({ ...receiver, key: null })).toEqual({
    ...receiver,
    key: null,
  });

  for (const changed of [
    { id: 'not-a-uuid' },
    { key: '' },
    { key: 'x'.repeat(201) },
    { name: 'Desktop' },
  ]) {
    expect(ExtensionReceiverSchema.safeParse({ ...receiver, ...changed }).success).toBe(false);
  }
});

test('pairing codes contain only a versioned exact origin and high entropy claim', () => {
  const input = { origin: 'http://127.0.0.1:3141', claim: 'a'.repeat(43) };
  const code = encodeExtensionCode(input);

  expect(code).toMatch(/^visor-extension:[A-Za-z0-9_-]+$/);
  expect(decodeExtensionCode(code)).toEqual(input);

  for (const value of [
    code + '\n',
    code + '=',
    'invalid',
    'visor-extension:' + 'x'.repeat(8193),
    'visor-extension:e30',
  ]) {
    expect(() => decodeExtensionCode(value)).toThrow();
  }

  for (const changed of [
    { origin: 'http://remote.example' },
    { origin: 'https://user:private@pi.example' },
    { origin: 'https://pi.example/?token=private' },
    { claim: 'weak' },
  ]) {
    expect(() => encodeExtensionCode({ ...input, ...changed })).toThrow();
  }

  expect(
    ExtensionClientOriginSchema.safeParse(`chrome-extension://${'a'.repeat(32)}`).success,
  ).toBe(true);

  for (const value of [
    `chrome-extension://${'a'.repeat(32)}/`,
    `chrome-extension://${'a'.repeat(32)}\n`,
    `chrome-extension://${'z'.repeat(32)}`,
    input.origin,
    'null',
  ]) {
    expect(ExtensionClientOriginSchema.safeParse(value).success).toBe(false);
  }
});
