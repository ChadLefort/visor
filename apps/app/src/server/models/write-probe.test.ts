import { afterEach, expect, it } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { childHome, removeChildHomes, runBun } from '~/lib/processes/bun-child.fixture';

import { WRITE_CHECK } from './write-probe.fixture';

afterEach(removeChildHomes);

const probe = (home: string, body: string) =>
  runBun(
    [
      '--eval',
      `
        import { rmSync, writeFileSync } from 'node:fs';
        ${WRITE_CHECK}
        ${body}
        console.log(JSON.stringify(settled()));
      `,
    ],
    { HOME: home, PATH: '/usr/bin:/bin', TZ: 'UTC' },
  );

// The tests that lean on it assert nothing changed, so it has to be able to say something did.
it('names what was added, rewritten or removed, and nothing when the directory was only read', async () => {
  const home = await childHome('visor-write-probe-');

  mkdirSync(join(home, 'kept'));
  writeFileSync(join(home, 'kept', 'same.json'), '{}');
  writeFileSync(join(home, 'kept', 'changed.json'), '{}');
  writeFileSync(join(home, 'gone.json'), '{}');

  const quiet = await probe(home, `await Bun.file(process.env.HOME + '/kept/same.json').text();`);

  expect(JSON.parse(quiet.stdout)).toEqual([]);

  const busy = await probe(
    home,
    `
      writeFileSync(process.env.HOME + '/kept/changed.json', '{"changed":true}');
      writeFileSync(process.env.HOME + '/kept/added.json', '{}');
      rmSync(process.env.HOME + '/gone.json');
    `,
  );

  expect(JSON.parse(busy.stdout)).toEqual([
    'gone.json',
    'kept',
    'kept/added.json',
    'kept/changed.json',
  ]);
});
