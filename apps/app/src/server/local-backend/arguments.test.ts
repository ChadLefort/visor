import { expect, test } from 'bun:test';

import { parseDaemonArguments } from './arguments';

test('the daemon takes its paths and a port for a new profile, nothing else', () => {
  expect(parseDaemonArguments(['--help'])).toEqual({ help: true });
  expect(parseDaemonArguments([])).toEqual({ help: false });
  expect(
    parseDaemonArguments(['--root', '/private/profile', '--resources', '/app', '--port', '4100']),
  ).toEqual({ help: false, root: '/private/profile', resourcesPath: '/app', port: 4100 });

  for (const args of [
    ['--port', '0'],
    ['--port', '65536'],
    ['--port', '41.5'],
    ['--port', '0x10'],
    ['--port', ''],
    ['--port', '4100', '--port', '4101'],
    ['--root', 'relative'],
    ['--share'],
    ['start'],
  ]) {
    expect(() => parseDaemonArguments(args), args.join(' ')).toThrow();
  }
});
