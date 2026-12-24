import { expect, it } from 'bun:test';
import { runInNewContext } from 'node:vm';

import { INTRO_FADE_MS, INTRO_MS } from '@visor/brand/intro';
import { LAUNCH_BACKGROUND } from '@visor/brand/palette';

import { launchIntroCss, launchIntroScript } from './launch-intro';

type Head = { framed?: boolean; loadedBefore?: boolean };

const NOW = 1_800_000_000_000;

const runHead = (
  window: Record<string, unknown>,
  { framed = false, loadedBefore = false }: Head,
) => {
  const document = {
    adoptedStyleSheets: [] as { css: string }[],
    documentElement: { dataset: {} as Record<string, string> },
  };

  const stored = new Map(loadedBefore ? [['visor:loaded', '1']] : []);

  const sessionStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  };

  window.top = framed ? {} : window;

  class CSSStyleSheet {
    css = '';
    replaceSync(css: string) {
      this.css = css;
    }
  }

  const context = { window, document, CSSStyleSheet, sessionStorage, Date: { now: () => NOW } };

  // oxlint-disable-next-line visor/comments -- the head script reruns on some navigations
  // The head runs again on some navigations.
  runInNewContext(launchIntroScript, context);
  runInNewContext(launchIntroScript, context);

  return {
    sheets: document.adoptedStyleSheets.map((sheet) => sheet.css),
    quiet: 'quietStart' in document.documentElement.dataset,
  };
};

const desktopHead = (window: Record<string, unknown>, framed = false) =>
  runHead(window, { framed }).sheets;

it('shows the launch intro in the desktop window once, and not in a tab', () => {
  const [sheet, ...more] = desktopHead({ visorDesktop: {}, __visorLaunchShown: NOW });

  expect(more).toEqual([]);
  expect(sheet).toStartWith('@media (prefers-reduced-motion: no-preference){');
  expect(sheet).toContain(`.launch-intro{position:fixed;inset:0;z-index:200;display:grid`);
  expect(sheet).toContain(`background:var(--bg-solid,${LAUNCH_BACKGROUND})`);
  expect(
    Number(
      new RegExp(`launch-intro-out ${INTRO_FADE_MS}ms ease-out (\\d+)ms forwards`).exec(
        sheet ?? '',
      )?.[1],
    ),
  ).toBe(INTRO_MS);
  expect(desktopHead({})).toEqual([]);
});

it("carries on from the window's launch page, and plays none once that has played", () => {
  const [sheet] = desktopHead({ visorDesktop: {}, __visorLaunchShown: NOW - 200 });

  const fade = Number(
    new RegExp(`launch-intro-out ${INTRO_FADE_MS}ms ease-out (\\d+)ms`).exec(sheet ?? '')?.[1],
  );

  const eye = Number(/launch-intro-eye \d+ms step-end (-\d+)ms both/.exec(sheet ?? '')?.[1]);

  expect([fade, eye]).toEqual([INTRO_MS - 200, -200]);
  expect(desktopHead({ visorDesktop: {}, __visorLaunchShown: NOW - INTRO_MS })).toEqual([]);
});

it('plays no intro on switching to another instance, in the window or a frame', () => {
  expect(desktopHead({ visorDesktop: {} })).toEqual([]);
  expect(desktopHead({}, true)).toEqual(['.launch-intro{display:none!important}']);
});

it('hides the mascot while loading after a switch or a switch back, and shows it on launch', () => {
  const launch = { visorDesktop: {}, __visorLaunchShown: NOW - 400 };

  expect(runHead({ ...launch }, {}).quiet).toBe(false);
  expect(runHead({ ...launch }, { loadedBefore: true }).quiet).toBe(true);
  expect(runHead({ visorDesktop: {} }, {}).quiet).toBe(true);
  expect(runHead({}, { framed: true }).quiet).toBe(true);
  expect(runHead({}, { loadedBefore: true }).quiet).toBe(false);
});

it('plays only the launch intro eye scan, with the mascot whole from the first frame', () => {
  const shown = INTRO_MS;
  const eye = /@keyframes launch-intro-eye\{(.*)\}$/.exec(launchIntroCss)?.[1] ?? '';

  const stops = [...eye.matchAll(/([\d.]+)%\{opacity:(\d)/g)].map(([, at, lit]) => [
    Number(at),
    lit,
  ]);

  const scan = Number(/launch-intro-eye (\d+)ms step-end both/.exec(launchIntroCss)?.[1]);

  const fade = Number(
    new RegExp(`launch-intro-out ${INTRO_FADE_MS}ms ease-out (\\d+)ms forwards`).exec(
      launchIntroCss,
    )?.[1],
  );

  expect(launchIntroCss).toContain('@media (prefers-reduced-motion: no-preference)');
  expect([scan, fade]).toEqual([shown, shown]);
  expect(stops[0]).toEqual([0, '0']);
  expect((Number(stops[1]?.[0]) / 100) * scan).toBeCloseTo(40, 0);
  expect(stops[1]?.[1]).toBe('1');
});
