import { expect, test } from 'bun:test';

import { BACKUP_NAME } from './backups';

test('a backup is named for when it was made and the build that made it', () => {
  expect(BACKUP_NAME.test('20261121-015217')).toBe(true);
  expect(BACKUP_NAME.test('20261121-015217-b0d0d2f33')).toBe(true);
  expect(BACKUP_NAME.test('20261121-015217-b0d0d2f33-dirty')).toBe(true);
  expect(BACKUP_NAME.test('20261121-015217-no-commit')).toBe(true);
  expect(BACKUP_NAME.test('replaced-20261121-015217')).toBe(false);
  expect(BACKUP_NAME.test('20261121-015217-../elsewhere')).toBe(false);
});
