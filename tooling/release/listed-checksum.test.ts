import { expect, test } from 'bun:test';

import { listedChecksum } from './listed-checksum';

const digest = 'c'.repeat(64);

test('reads a checksum file, with or without the line that names the commit', () => {
  expect(listedChecksum(`${digest}  Visor-0.1.0.dmg\n`, 'Visor-0.1.0.dmg')).toBe(digest);
  expect(listedChecksum(`# 28302f050\n${digest}  Visor.tar.gz\n`, 'Visor.tar.gz')).toBe(digest);
});

test('gives nothing for another file or a file without a checksum', () => {
  expect(listedChecksum(`${digest}  Visor-0.1.0.dmg\n`, 'Visor.tar.gz')).toBeUndefined();
  expect(listedChecksum('# 28302f050\n', 'Visor.tar.gz')).toBeUndefined();
});
