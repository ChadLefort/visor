import { expect, test } from 'bun:test';

import { parseProbe, remoteSocket } from './probe';

test("finds Rex's socket on Linux from its runtime directory, or the uid's", () => {
  const linux = parseProbe('Linux\n/home/chell\n/run/user/1000\n1000\n');
  const bare = parseProbe('Linux\n/home/chell\n\n1000\n');

  expect(linux && remoteSocket(linux)).toBe('/run/user/1000/rex/server.sock');
  expect(bare && remoteSocket(bare)).toBe('/run/user/1000/rex/server.sock');
});

test("finds Rex's socket on a Mac in its home", () => {
  const mac = parseProbe('Darwin\n/Users/chell\n\n501\n');

  expect(mac && remoteSocket(mac)).toBe('/Users/chell/Library/Application Support/rex/server.sock');
});

test.each([
  ['a variable in the home', 'Linux\n/x/${GITHUB_TOKEN}\n\n1000\n'],
  ['a % token in the home', 'Linux\n/home/%u\n\n1000\n'],
  ['a colon in the runtime directory', 'Linux\n/home/chell\n/run:/x\n1000\n'],
  ['a space', 'Linux\n/home/chell smith\n\n1000\n'],
  ['a relative home', 'Linux\nhome/chell\n\n1000\n'],
  ['unicode', 'Linux\n/home/çhell\n\n1000\n'],
  ['another system', 'FreeBSD\n/home/chell\n\n1000\n'],
  ['a uid that is not a number', 'Linux\n/home/chell\n\nroot\n'],
  ['an extra line', 'Linux\n/home/chell\n\n1000\nmore\n'],
  ['a missing line', 'Linux\n/home/chell\n1000\n'],
  ['a login banner', 'Welcome\nLinux\n/home/chell\n\n1000\n'],
  ['nothing', ''],
])('refuses an answer with %s', (_name, output) => {
  expect(parseProbe(output)).toBeUndefined();
});
