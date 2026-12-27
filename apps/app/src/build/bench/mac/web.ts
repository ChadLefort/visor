import { formatValue, table } from '../metrics';
import type { Metric } from '../metrics';

const SCREENS = {
  home: '/',
  chats: '/chat',
  ticket: '/work/$key',
  'heavy chat': undefined,
  calendar: '/calendar',
  todos: '/todos',
  jira: '/jira',
  github: '/github',
  code: '/code',
} as const;

const valueOf = (metrics: Metric[], name: string) =>
  metrics.find((metric) => metric.name === name)?.value;

const shown = (value: number | undefined, unit: 'ms' | 'count') =>
  value === undefined ? '-' : formatValue(value, unit);

export const formatMacVersusWeb = (mac: Metric[], web: Metric[]) =>
  table([
    [
      'screen',
      'web cold load lcp',
      'mac switch content',
      'mac data',
      'mac revisit',
      'web cold load requests',
      'mac requests',
      'revisit requests',
      '',
    ],
    ...Object.entries(SCREENS).map(([screen, page]) => {
      const lcp = page && valueOf(web, `load: ${page} lcp`);
      const requests = page && valueOf(web, `load: ${page} api requests`);
      const data = valueOf(mac, `mac: visit ${screen} data`);
      const made = valueOf(mac, `mac: visit ${screen} api requests`);
      const slower = lcp !== undefined && data !== undefined && data > lcp;
      const more = requests !== undefined && made !== undefined && made > requests;

      return [
        screen,
        shown(lcp, 'ms'),
        shown(valueOf(mac, `mac: visit ${screen} first content`), 'ms'),
        shown(data, 'ms'),
        shown(valueOf(mac, `mac: revisit ${screen} data`), 'ms'),
        shown(requests, 'count'),
        shown(made, 'count'),
        shown(valueOf(mac, `mac: revisit ${screen} api requests`), 'count'),
        [slower ? 'SLOWER' : '', more ? 'MORE REQUESTS' : ''].filter(Boolean).join(', '),
      ];
    }),
  ]);
