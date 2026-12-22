import { formatValue, table } from '../metrics';
import type { Metric } from '../metrics';

/** Each screen the visits script opens, beside the web page `measureLoads` loads for it, if any. */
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

/**
 * Each screen the Mac bench visits beside the web page its cold loads measure, and a flag where the
 * Mac's data arrives later than the web's largest paint or it makes more API requests. A web cold
 * load starts the whole app, so its requests include the app's own; a Mac visit switches to the
 * screen in an app already running.
 */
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
