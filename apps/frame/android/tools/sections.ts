import { setSystemTime } from 'bun:test';
import { join } from 'node:path';

/**
 * Writes the web frame's fixture sections as the native app's test resources, so its parsers read
 * what the web frame's tests send: `bun tools/sections.ts`, or with `--check` to fail when the
 * written files differ. Day keys come from the local date, so this runs in UTC, at one instant.
 */
if (process.env.TZ !== 'UTC') throw new Error('Run tools/sections.ts with TZ=UTC.');

/** The instant every fixture is built around: Thursday, November 12, 2026, 3 PM UTC. */
const NOW = Date.UTC(2026, 10, 12, 15);

// Fixtures that read the clock themselves read this instant too.
setSystemTime(NOW);

const { fixtureChat, fixtureSections, fixtureTheme } =
  await import('@visor/frame/src/testing/sections.fixture');

const folder = join(import.meta.dir, '../src/test/resources/sections');

const files: Record<string, unknown> = {
  ...fixtureSections(NOW),
  theme: fixtureTheme('one-dark'),
  chat: fixtureChat(),
};

const check = process.argv.includes('--check');
const stale: string[] = [];

for (const [name, value] of Object.entries(files)) {
  const path = join(folder, `${name}.json`);
  const text = `${JSON.stringify(value, null, 2)}\n`;

  if (!check) await Bun.write(path, text);
  else if (!(await Bun.file(path).exists()) || (await Bun.file(path).text()) !== text)
    stale.push(path);
}

if (stale.length) {
  console.error(`Stale, run \`TZ=UTC bun tools/sections.ts\`:\n${stale.join('\n')}`);
  process.exit(1);
}
