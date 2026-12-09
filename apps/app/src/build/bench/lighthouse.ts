import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromeExecutable } from '@visor/testing/browser/chrome';
import { DEMO_NOW } from '@visor/testing/demo/demo-clock';
import type { Config } from 'lighthouse';
import { chromium } from 'playwright';

import { moveClock } from '~/demo/clock';

import {
  CATEGORIES,
  failingAudits,
  lighthouseMetrics,
  LighthouseResultSchema,
} from './lighthouse-result';
import type { LighthouseResult } from './lighthouse-result';
import type { Metric } from './metrics';
import { ownCleanup } from './process';

const LIGHTHOUSE_PAGES = {
  '/chat': '/chat',
  '/development/$key': '/development/TEST-436',
  '/todos': '/todos',
  '/settings': '/settings',
};

const FORM_FACTORS = ['desktop', 'phone'] as const;

type FormFactor = (typeof FORM_FACTORS)[number];

// oxlint-disable-next-line visor/comments
// Lighthouse's own mobile run is a budget Android phone on slow 4G: 150 ms round trips, 1.6 Mbps
// and a CPU four times slower than this Mac. Phones reach Visor over home Wi-Fi, so the phone run
// keeps Lighthouse's phone screen with Wi-Fi's round trips and a CPU half as fast.
const PHONE_ON_WIFI: Config = {
  extends: 'lighthouse:default',
  settings: { throttling: { rttMs: 5, throughputKbps: 100_000, cpuSlowdownMultiplier: 2 } },
};

const RUNS = 3;

const auditedPath = (result: LighthouseResult, label: string, url: string) => {
  if (result.runtimeError) {
    throw new Error(
      `Lighthouse failed on ${label}: ${result.runtimeError.code} ${result.runtimeError.message}`,
    );
  }

  const { pathname } = new URL(result.finalDisplayedUrl);

  if (pathname !== url && !pathname.startsWith(`${url}/`)) {
    throw new Error(`Lighthouse audited ${pathname} instead of ${url} for ${label}.`);
  }
};

const debuggingChrome = async () => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-bench-lighthouse-'));

  const context = await chromium.launchPersistentContext(profile, {
    executablePath: chromeExecutable(),
    viewport: null,
    args: ['--remote-debugging-port=0'],
  });

  const stop = async () => {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  };

  const release = ownCleanup(stop);

  const close = async () => {
    release();
    await stop();
  };

  try {
    // oxlint-disable-next-line visor/comments
    // Playwright pauses each new tab, Lighthouse's too, until its init scripts are in.
    await context.addInitScript(moveClock, Date.parse(DEMO_NOW) - Date.now());

    // oxlint-disable-next-line visor/comments
    // Chrome writes the port it picked into the profile's DevToolsActivePort, first line.
    const [port] = (await Bun.file(join(profile, 'DevToolsActivePort')).text()).split('\n');

    return { port: Number(port), close };
  } catch (error) {
    await close();
    throw error;
  }
};

const reportName = (page: string, formFactor: FormFactor) =>
  `${page.replaceAll(/[^\w]+/g, '-').replaceAll(/^-|-$/g, '')}-${formFactor}`;

export const measureLighthouse = async (
  origin: string,
  reports: string,
  progress: (message: string) => void,
): Promise<Metric[]> => {
  const { default: lighthouse, desktopConfig, generateReport } = await import('lighthouse');
  const chrome = await debuggingChrome();
  const metrics: Metric[] = [];

  await mkdir(reports, { recursive: true });

  try {
    for (const [name, url] of Object.entries(LIGHTHOUSE_PAGES)) {
      for (const formFactor of FORM_FACTORS) {
        const label = `${name} ${formFactor}`;
        const results: LighthouseResult[] = [];
        let report = '';

        for (let run = 0; run < RUNS; run += 1) {
          const runner = await lighthouse(
            origin + url,
            {
              port: chrome.port,
              logLevel: 'error',
              onlyCategories: Object.keys(CATEGORIES),
            },
            formFactor === 'desktop' ? desktopConfig : PHONE_ON_WIFI,
          );

          if (!runner) throw new Error(`Lighthouse returned nothing for ${label}.`);

          const result = LighthouseResultSchema.parse(runner.lhr);

          auditedPath(result, label, url);
          results.push(result);
          report = generateReport(runner.lhr, 'html');
        }

        const path = join(reports, `${reportName(name, formFactor)}.html`);

        await Bun.write(path, report);
        progress(`bench: lighthouse ${label} report ${path}`);

        const failing = failingAudits(results[RUNS - 1]);

        if (failing.length) progress(`bench: lighthouse ${label} fails ${failing.join(', ')}`);

        metrics.push(...lighthouseMetrics(label, results));
      }
    }
  } finally {
    await chrome.close();
  }

  return metrics;
};
