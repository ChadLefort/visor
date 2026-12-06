import { expect, test } from 'bun:test';

import { destination, endpointKey, firstEndpoint, parseEndpoint } from './endpoint';

test('reads an SSH address with or without a user and port', () => {
  expect(parseEndpoint('ssh://chell@atlas.aperture.example')).toEqual({
    user: 'chell',
    host: 'atlas.aperture.example',
  });
  expect(parseEndpoint('ssh://10.0.0.7:2222')).toEqual({ host: '10.0.0.7', port: 2222 });
  expect(parseEndpoint('ssh://git_bot.1@pbody-2:65535')).toEqual({
    user: 'git_bot.1',
    host: 'pbody-2',
    port: 65_535,
  });
});

test.each([
  ['an option for a host', 'ssh://-oProxyCommand=touch%20pwned'],
  ['an option for a user', 'ssh://-oProxyCommand=x@atlas'],
  ['an option after the host', 'ssh://atlas -oProxyCommand=x'],
  ['a space', 'ssh://chell@atl as'],
  ['a newline', 'ssh://atlas\n-oProxyCommand=x'],
  ['a trailing newline', 'ssh://atlas\n'],
  ['unicode', 'ssh://chell@аtlas'],
  ['a % token', 'ssh://atlas%h'],
  ['a variable', 'ssh://${HOME}@atlas'],
  ['command substitution', 'ssh://$(id)@atlas'],
  ['IPv6', 'ssh://[::1]:22'],
  ['port zero', 'ssh://atlas:0'],
  ['a port out of range', 'ssh://atlas:65536'],
  ['a padded port', 'ssh://atlas:022'],
  ['an empty port', 'ssh://atlas:'],
  ['a path', 'ssh://atlas/tmp'],
  ['a query', 'ssh://atlas?x=1'],
  ['a fragment', 'ssh://atlas#x'],
  ['two users', 'ssh://a@b@atlas'],
  ['another scheme', 'http://atlas'],
  ['no scheme', 'chell@atlas'],
  ['nothing', ''],
])('refuses %s', (_name, text) => {
  expect(parseEndpoint(text)).toBeUndefined();
});

test('takes the first address it can read', () => {
  expect(firstEndpoint(['ssh://-oX', 'ssh://atlas', 'ssh://pbody'])).toEqual({ host: 'atlas' });
  expect(firstEndpoint(['mosh://atlas'])).toBeUndefined();
});

test('names the destination from the parts it read', () => {
  expect(destination({ user: 'chell', host: 'atlas' })).toBe('chell@atlas');
  expect(destination({ host: 'atlas' })).toBe('atlas');
});

test('keys the same address the same way however it was written', () => {
  const key = endpointKey({ user: 'chell', host: 'Atlas' });

  expect(endpointKey({ user: 'chell', host: 'atlas', port: 22 })).toBe(key);
  expect(endpointKey({ user: 'glados', host: 'atlas' })).not.toBe(key);
  expect(endpointKey({ user: 'chell', host: 'atlas', port: 2222 })).not.toBe(key);
  expect(key).toMatch(/^[0-9a-f]{16}$/);
});
