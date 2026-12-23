import { expect, it } from 'bun:test';

import { measured } from '../metrics';
import { formatInteractionsBeside } from './beside';

it('sets each interaction on the Mac beside the same one on the web', () => {
  const report = formatInteractionsBeside([
    measured('mac step', 'mac: click todos to content', 300),
    measured('mac step', 'mac: click jira to content', 500),
    measured('mac step', 'mac: web page switch time', 90),
  ]);

  const row = (name: string) => report.split('\n').find((line) => line.startsWith(name));

  expect(row('switch pages')).toMatch(/400\.0 ms\s+90\.0 ms$/);
  expect(row('memory after browsing')).toMatch(/-\s+-$/);
});
