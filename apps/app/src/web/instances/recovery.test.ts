import { afterEach, expect, it } from 'bun:test';

import { RECOVERY_KEY } from '@visor/shared/link/instances';
import { resumeAppPage } from '@visor/shared/link/link';
import { memoryStorage } from '@visor/testing/memory-storage.fixture';
import { clearPersistedStores } from '@visor/ui/state/persisted';

import { framedPage, showInstance } from './frame';
import {
  readResume,
  rememberedInstancePage,
  rememberInstance,
  rememberOfflineInstances,
  rememberPage,
} from './recovery';

const items = memoryStorage();
const page = globalThis as { localStorage?: unknown };

afterEach(() => {
  clearPersistedStores([RECOVERY_KEY]);
});

it('remembers the page and the instance shown in front, each without losing the other', () => {
  const mac = 'https://pi-mac.example.com';

  rememberPage('/chat/CHAT-3');
  rememberInstance(mac, '/');
  rememberInstance(mac, '/chat/CHAT-9?diff=branch');
  expect(readResume()).toEqual({
    page: '/chat/CHAT-3',
    instance: { url: mac, page: '/chat/CHAT-9?diff=branch' },
  });

  rememberInstance(null);
  rememberPage('/jira/PROJ-12');
  expect(readResume()).toEqual({ page: '/jira/PROJ-12' });
  expect(rememberedInstancePage(mac)).toBe('/chat/CHAT-9?diff=branch');
});

it('only keeps pages on this app, and gets by without storage', () => {
  rememberPage('https://elsewhere.example.com/');
  rememberPage('//elsewhere.example.com/');
  expect(readResume()).toEqual({});

  items.set(
    RECOVERY_KEY,
    JSON.stringify({ state: { resume: { page: 5, instance: { url: 'x' } } }, version: 1 }),
  );
  rememberPage('/chat');
  expect(readResume()).toEqual({ page: '/chat' });

  delete page.localStorage;
  rememberPage('/jira/PROJ-12');
  expect(readResume()).toEqual({ page: '/jira/PROJ-12' });
});

it('remembers each instance the app shows in front of itself, and forgets it on coming home', () => {
  showInstance('https://pi-mac.example.com', '/chat/CHAT-2');
  expect(readResume().instance).toEqual({
    url: 'https://pi-mac.example.com',
    page: '/chat/CHAT-2',
  });

  showInstance(null);
  expect(readResume().instance).toBeUndefined();
});

it('keeps only the destination of a one-time sign-in for recovery', () => {
  const origin = 'https://mac.example';

  rememberInstance(origin, '/api/auth/linked?claim=secret&next=%2Fchat%2Fchat-2');
  expect(readResume().instance).toEqual({ url: origin, page: '/chat/chat-2' });
  expect(resumeAppPage('/api/auth/linked?claim=secret&next=%2Fapi%2Fauth%2Fsign-out')).toBe('/');
  expect(resumeAppPage('/api/auth/linked?claim=secret&next=%2F%2Fevil.example')).toBe('/');
  expect(resumeAppPage('/api/auth/sign-out')).toBe('/');
  expect(resumeAppPage('/sign-in')).toBe('/');
  expect(resumeAppPage('/setup')).toBe('/');
});

it("reads a framed page's report of where it is", () => {
  expect(framedPage({ type: 'visor:frame-page', page: '/chat/CHAT-1' })).toBe('/chat/CHAT-1');
  expect(framedPage({ type: 'visor:frame-page', page: 4 })).toBeUndefined();
  expect(framedPage({ type: 'visor:switch-instance', url: '/' })).toBeUndefined();
});

it('keeps only safe instance names and origins, without credentials or extra settings', () => {
  const instances = [
    { name: 'Mac', url: 'https://mac.example', secret: 'not saved' },
    { name: 'Bad', url: 'https://user:password@mac.example' },
    { name: 'Script', url: 'javascript:alert(1)' },
  ];

  rememberPage('/chat');
  rememberOfflineInstances(instances);
  expect(JSON.parse(items.get(RECOVERY_KEY) ?? '').state).toEqual({
    resume: { page: '/chat' },
    instances: [{ name: 'Mac', url: 'https://mac.example' }],
  });
  delete page.localStorage;
  expect(() => rememberOfflineInstances(instances)).not.toThrow();
});
