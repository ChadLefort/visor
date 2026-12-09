import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { frameShotsBanner } from '@visor/testing/frame/frame-shots';

import { FIXTURE_CODE, startFrameServer } from './src/testing/server.fixture';
import {
  SHOT_ALBUMS,
  shotCatalog,
  shotPhoto,
  shotSections,
  shotSettings,
} from './src/testing/shots.fixture';

/**
 * The frame for the site's screenshots (apps/site/screenshots/capture.ts): serves the built page
 * on the stand-in Visor with the Enrichment Center's sections, dated from `--now`, on `--port` or a
 * free one, and writes what Settings, Frame shows of it to `--data` as JSON. Build the page first
 * with `bun run build`.
 */
const { values } = parseArgs({
  options: { port: { type: 'string' }, now: { type: 'string' }, data: { type: 'string' } },
});

const now = Date.parse(values.now ?? '');

if (!values.data || Number.isNaN(now)) {
  throw new Error('Usage: bun shots.ts --now=<ISO instant> --data=<file> [--port=<port>]');
}

const sections = shotSections(now, 'UTC');

const server = startFrameServer({
  dist: resolve(import.meta.dir, 'dist'),
  paired: false,
  port: Number(values.port ?? 0),
  now,
  timeZone: 'UTC',
  photo: shotPhoto,
});

for (const [name, data] of Object.entries(sections)) server.push(name, data);

await Bun.write(
  values.data,
  JSON.stringify({
    sections,
    settings: shotSettings(now),
    catalog: shotCatalog(now),
    albums: SHOT_ALBUMS,
  }),
);

console.log(frameShotsBanner(`${server.url}#pair=${FIXTURE_CODE}`));

const stop = () => {
  void server.stop();
  process.exit(0);
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
