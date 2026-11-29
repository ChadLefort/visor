import { expect, test } from 'bun:test';

import { parseWebLaunchOptions, webLaunchHelp } from './web-launch-options';

test('development and production stay headless unless opening is explicitly requested', () => {
  expect(parseWebLaunchOptions([])).toEqual({ help: false, open: false });
  expect(parseWebLaunchOptions(['--open']).open).toBe(true);
  expect(parseWebLaunchOptions(['--no-open']).open).toBe(false);
  expect(parseWebLaunchOptions(['--help'])).toEqual({ help: true, open: false });

  for (const mode of ['dev', 'start'] as const) expect(webLaunchHelp(mode)).toContain('--no-open');

  for (const args of [
    ['--host', '0.0.0.0'],
    ['--open=false'],
    ['--open', '--no-open'],
    ['https://evil.invalid'],
  ]) {
    expect(() => parseWebLaunchOptions(args)).toThrow('Use --open');
  }
});
