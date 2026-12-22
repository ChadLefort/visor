import { formatValue, table } from '../metrics';
import type { Metric } from '../metrics';

const GROUP = 'mac: ';
const READING = ' frame p50';

const refreshes = (value: number, refreshMs: number) => `${(value / refreshMs).toFixed(1)}x`;

export const formatTargets = (metrics: Metric[]) => {
  const values = new Map(metrics.map((metric) => [metric.name, metric]));

  const steps = metrics
    .filter(({ name, target }) => name.endsWith(READING) && target !== undefined)
    .map(({ name, target: refreshMs = 0, value }) => {
      const step = name.slice(GROUP.length, -READING.length);
      const of = (reading: string) => values.get(`${GROUP}${step} ${reading}`);
      const hitch = of('hitch ratio')?.value ?? 0;
      const dropped = of('dropped frames')?.value ?? 0;
      const worst = of('worst frame')?.value ?? value;
      const time = of('time');
      const answer = time?.target === undefined ? undefined : time.value;
      const uneven = of('samples with dropped frames')?.value ?? 0;
      const late = answer !== undefined && answer > refreshMs * 1.5;

      return { step, refreshMs, value, hitch, dropped, worst, uneven, answer, late };
    });

  if (!steps.length) return '';

  const onTarget = steps.filter(({ uneven, late }) => !uneven && !late).length;

  return [
    `${onTarget} of ${steps.length} steps hold the display's refresh, with no dropped frames and no late answer:`,
    table([
      ['step', 'typical frame', 'worst frame', 'dropped', 'time spent late', 'answer', ''],
      ...steps
        .toSorted((a, b) => b.hitch - a.hitch)
        .map(({ step, refreshMs, value, hitch, dropped, worst, uneven, answer, late }) => [
          step,
          refreshes(value, refreshMs),
          refreshes(worst, refreshMs),
          formatValue(dropped, 'count'),
          `${(hitch / 10).toFixed(1)}%`,
          answer === undefined ? '-' : refreshes(answer, refreshMs),
          [uneven ? 'DROPS FRAMES' : '', late ? 'LATE ANSWER' : ''].filter(Boolean).join(', '),
        ]),
    ]),
  ].join('\n');
};
