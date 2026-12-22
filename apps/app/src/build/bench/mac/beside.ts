import { ticketPath } from '@visor/shared/chats/ticket-path';
import type { Page } from 'playwright';
import * as z from 'zod/mini';

import { HEAVY_CHAT_TITLE } from '~/demo/heavy-chat/history';

import { closeBrowser, openSettled, settled, timed } from '../browser';
import { formatValue, measured, median, table } from '../metrics';
import type { Kind, Metric } from '../metrics';
import { chromeCpu, chromeMemory } from './process-tree';
import { chatKey } from './run';

const ROUNDS = 5;
const IDLE_MS = 10_000;
const COMPOSER = '.composer-wrap .cm-content';
const TYPED = 'the quick brown fox jumps over the lazy dog ';

const NumbersSchema = z.array(z.number()).check(z.minLength(1));

const LIST = `[...document.querySelectorAll('*')].filter((each) => each.scrollHeight > each.clientHeight + 1000 && /auto|scroll/.test(getComputedStyle(each).overflowY)).toSorted((a, b) => b.scrollHeight - a.scrollHeight)[0]`;

const go = (page: Page, href: string) =>
  page.evaluate(`window.__TSR_ROUTER__.navigate({ href: ${JSON.stringify(href)} })`);

const home = async (page: Page) => {
  await go(page, '/');
  await settled(page, '/', 30_000, 400);
};

const opening = async (page: Page, href: string, met: string) => {
  await home(page);

  return z.number().parse(
    await page.evaluate(`new Promise((done, fail) => {
      const started = performance.now();
      const look = () => {
        if (performance.now() - started > 20000) return fail(new Error('${href} did not show.'));
        if (${met}) return requestAnimationFrame(() => done(performance.now() - started));
        requestAnimationFrame(look);
      };
      window.__TSR_ROUTER__.navigate({ href: ${JSON.stringify(href)} });
      look();
    })`),
  );
};

const scrolling = async (page: Page) =>
  NumbersSchema.parse(
    await page.evaluate(`new Promise((done) => {
      const list = ${LIST};
      const from = list.scrollTop;
      const frames = [];
      let started;
      let last;
      const tick = (now) => {
        started ??= now;
        if (last !== undefined) frames.push(now - last);
        last = now;
        const elapsed = (now - started) / 1000;
        list.scrollTop = from - 2400 * Math.max(0, elapsed < 3 ? elapsed : 6 - elapsed);
        if (elapsed < 6) requestAnimationFrame(tick);
        else done(frames);
      };
      requestAnimationFrame(tick);
    })`),
  );

const hitch = (frames: number[]) => {
  const refresh = median(frames);
  const late = frames.filter((frame) => Math.round(frame / refresh) > 1);

  return (
    late.reduce((total, frame) => total + frame - refresh, 0) /
    (frames.reduce((total, frame) => total + frame, 0) / 1000)
  );
};

const repeat = async (measure: () => Promise<number>) => {
  const values: number[] = [];

  for (let round = 0; round < ROUNDS; round += 1) values.push(await measure());

  return median(values);
};

const reading = (kind: Kind, name: string, value: number): Metric => ({
  ...measured(kind, `mac: web ${name}`, value),
  informational: true,
});

export const measureWebBeside = async (origin: string): Promise<Metric[]> => {
  await closeBrowser();

  const { page, close } = await openSettled(`${origin}/`);
  const chat = ticketPath(await chatKey(origin, HEAVY_CHAT_TITLE));

  try {
    await Bun.sleep(3000);

    const before = chromeCpu();

    await Bun.sleep(IDLE_MS);

    const idle = chromeCpu() - before;
    const opened = await repeat(() => opening(page, chat, `Boolean(${LIST})`));

    await settled(page, chat, 30_000);

    const scrolled = await repeat(async () => hitch(await scrolling(page)));

    await page.click(COMPOSER);

    const typed = await timed(page, 'Typing', () => page.keyboard.type(TYPED));

    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');

    const pages: number[] = [];

    for (const href of ['/todos', '/calendar', '/jira', '/github']) {
      pages.push(await opening(page, href, `location.pathname === '${href}'`));
    }

    await home(page);
    await Bun.sleep(3000);

    return [
      reading('mac cpu', 'idle cpu', idle),
      reading('mac step', 'open heavy chat time', opened),
      reading('mac hitch', 'scroll heavy chat hitch ratio', scrolled),
      reading('mac step', 'typing time', median(typed.map(({ duration }) => duration))),
      reading('mac step', 'page switch time', median(pages)),
      reading('mac memory', 'memory after browsing', chromeMemory()),
    ];
  } finally {
    await close();
    await closeBrowser();
  }
};

const BESIDE = [
  ['open the heavy chat', ['open conversation time'], 'open heavy chat time'],
  ['time late, scrolling it', ['scroll heavy chat hitch ratio'], 'scroll heavy chat hitch ratio'],
  ['a key to its frame', ['typing time'], 'typing time'],
  [
    'switch pages',
    ['todos', 'calendar', 'jira', 'github'].map((place) => `click ${place} to content`),
    'page switch time',
  ],
  ['cpu in 10 s at rest', ['idle cpu'], 'idle cpu'],
  ['memory after browsing', ['memory after browsing'], 'memory after browsing'],
] as const;

export const formatInteractionsBeside = (metrics: Metric[]) => {
  const of = (name: string) => metrics.find((metric) => metric.name === `mac: ${name}`);

  return table([
    ['interaction', 'mac', 'web'],
    ...BESIDE.map(([what, names, web]) => {
      const mac = names.flatMap((name) => of(name) ?? []);
      const beside = of(`web ${web}`);

      return [
        what,
        mac.length ? formatValue(median(mac.map(({ value }) => value)), mac[0].unit) : '-',
        beside ? formatValue(beside.value, beside.unit) : '-',
      ];
    }),
  ]);
};
