import { expect, it } from 'bun:test';

import { formatMacVersusWeb } from './mac-web';
import { measured } from './metrics';

it('flags a screen whose data comes later than the web page paints, or that asks for more', () => {
  const report = formatMacVersusWeb(
    [
      measured('mac step', 'mac: visit jira data', 900),
      measured('requests', 'mac: visit jira api requests', 2),
      measured('mac step', 'mac: visit todos data', 100),
      measured('requests', 'mac: visit todos api requests', 6),
      measured('mac step', 'mac: visit code data', 100),
      measured('requests', 'mac: visit code api requests', 1),
    ],
    [
      measured('lcp', 'load: /jira lcp', 400),
      measured('requests', 'load: /jira api requests', 3),
      measured('lcp', 'load: /todos lcp', 400),
      measured('requests', 'load: /todos api requests', 3),
      measured('lcp', 'load: /code lcp', 400),
      measured('requests', 'load: /code api requests', 3),
    ],
  );

  const row = (screen: string) => report.split('\n').find((line) => line.startsWith(`${screen} `));

  expect(row('jira')).toEndWith('SLOWER');
  expect(row('todos')).toEndWith('MORE REQUESTS');
  expect(row('code')).not.toMatch(/SLOWER|MORE/);
  expect(row('heavy chat')).toContain('-');
});
