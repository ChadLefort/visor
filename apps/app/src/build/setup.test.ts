import { expect, it } from 'bun:test';

import { launchAgent, parseSetupArguments, systemdUnit } from './setup';

it('reads service, hostname and skip flags, and rejects anything else', () => {
  expect(parseSetupArguments([])).toEqual({
    service: false,
    start: true,
    voice: true,
    hostname: 'visor.local',
  });
  expect(
    parseSetupArguments(['--service', '--hostname', 'visor-tower.local', '--no-start']),
  ).toEqual({ service: true, start: false, voice: true, hostname: 'visor-tower.local' });
  expect(parseSetupArguments(['--no-voice', '--help'])).toBe('help');

  for (const args of [['--hostname', 'tower'], ['--hostname'], ['--share']]) {
    expect(() => parseSetupArguments(args)).toThrow('Use --help');
  }
});

it('starts, shares and stops the backend from the checkout with the Bun running setup under systemd', () => {
  const unit = systemdUnit(
    '/home/owner/development/visor',
    'visor-tower.local',
    '/home/owner/.bun/bin/bun',
  );

  expect(unit).toContain('Type=oneshot\nRemainAfterExit=yes');
  expect(unit).toContain('WorkingDirectory=/home/owner/development/visor\n');
  expect(unit).toContain(
    'ExecStart="/home/owner/.bun/bin/bun" src/server/local-backend/cli.ts start',
  );
  expect(unit).toContain('ExecStart=-"/home/owner/.bun/bin/bun"');
  expect(unit).toContain(
    'ExecStop="/home/owner/.bun/bin/bun" src/server/local-backend/cli.ts stop',
  );
  expect(unit).not.toContain('node_modules');
  expect(unit).toContain('share --hostname visor-tower.local');
  expect(unit).toContain('WantedBy=default.target');
});

it('keeps the detached backend alive under launchd and escapes paths', () => {
  const plist = launchAgent(
    '/Users/me/R&D/visor',
    'visor.local',
    '/Users/me/log',
    '/Users/me/B&B/.bun/bin/bun',
  );

  expect(plist).toContain('<key>AbandonProcessGroup</key>\n  <true/>');
  expect(plist).toContain('<string>/Users/me/B&amp;B/.bun/bin/bun</string>\n  </array>');
  expect(plist).toContain('<string>/Users/me/R&amp;D/visor</string>');
  expect(plist).toContain('start &amp;&amp; "$0" src/server/local-backend/cli.ts share');
  expect(plist).not.toContain('R&D');
  expect(plist).not.toContain('B&B');
});
