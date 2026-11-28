import { afterEach, expect, test } from 'bun:test';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { CouncilFiles } from '@visor/shared/council-files';

import { loadCouncilCatalog } from '~/server/council/catalog';
import { CO_REVIEW } from '~/server/council/co-review.fixture';

import { checkCouncil, COUNCIL_TEMPLATE, createCouncilFiles } from './council-files';

const folders: string[] = [];

afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const council = (description: string) =>
  `---\ndescription: ${description}\nbestOfN:\n  workers:\n    - model: anthropic/opus\n      count: 2\n---\n\nReview $@\n`;

const write = async (directory: string, file: string, text = council(file)) => {
  await mkdir(join(directory, file, '..'), { recursive: true });
  await writeFile(join(directory, `${file}.md`), text);
};

// Pi's prompts, the profile's councils and one project, all empty to start.
const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-council-files-'));
  const project = join(root, 'project');

  folders.push(root);
  await mkdir(project);

  const places = {
    root,
    project,
    pi: join(root, 'pi-prompts'),
    visor: join(root, 'profile', 'councils'),
    projectPi: join(project, '.pi', 'prompts'),
    projectVisor: join(project, '.visor', 'councils'),
  };

  const files = createCouncilFiles({
    folders: { piPrompts: places.pi, profileCouncils: places.visor },
    projects: async () => [project],
  });

  return { ...places, files };
};

const rows = (listed: CouncilFiles) =>
  listed.files.map(({ scope, folder, file, replaced, replaces, error }) =>
    [scope, folder, file, replaced ? 'replaced' : replaces ? 'replaces' : '', error ?? '']
      .join(' ')
      .trim(),
  );

test('lists councils lowest first, marks which one wins, and passes over other prompts', async () => {
  const f = await fixture();

  await write(f.pi, 'co/co-review', CO_REVIEW);
  await write(f.pi, 'commit', '---\ndescription: Commit\n---\nCommit it.');
  await write(f.pi, 'Broken', '---\nbestOfN:\n  workers: many\n---\nBody');
  await write(f.visor, 'co-review');
  await write(f.projectVisor, 'Check');

  const listed = await f.files.list(f.project);

  expect(listed.folders.map((folder) => `${folder.scope} ${folder.folder}`)).toEqual([
    'global pi',
    'global visor',
    'project pi',
    'project visor',
  ]);
  expect(rows(listed)).toEqual([
    expect.stringMatching(/^global pi Broken {2}Its bestOfN block is unreadable/),
    'global pi co/co-review replaced',
    'global visor co-review replaces',
    'project visor Check',
  ]);
  expect(listed.files[1]).toMatchObject({
    name: 'co-review',
    path: join(f.pi, 'co', 'co-review.md'),
    writable: true,
    text: CO_REVIEW,
    look: { lineup: { mode: 'review', digest: true } },
  });
  expect(listed.limits).toEqual([]);
  // Without a project, only the councils every project gets.
  expect(rows(await f.files.list())).toHaveLength(3);
});

test('a save checks the text first, and keeps a Pi prompt a council', async () => {
  const f = await fixture();
  const place = { folder: 'pi', file: 'co/co-review' } as const;

  await write(f.pi, 'co/co-review', CO_REVIEW);

  await expect(
    f.files.save({ ...place, text: '---\ndescription: Review\n---\nReview it.' }),
  ).rejects.toThrow('Keep the bestOfN block, or this stops being a council.');
  await expect(
    f.files.save({ ...place, text: '---\nbestOfN:\n  workers: many\n---\n' }),
  ).rejects.toThrow('Its bestOfN block is unreadable');
  expect(await readFile(join(f.pi, 'co', 'co-review.md'), 'utf8')).toBe(CO_REVIEW);

  expect(await f.files.save({ ...place, text: council('Fresh') })).toMatchObject({
    file: 'co/co-review',
    look: { description: 'Fresh' },
  });
  await expect(f.files.save({ ...place, file: 'gone', text: council('Gone') })).rejects.toThrow(
    "gone.md isn't in that folder any more.",
  );
  // Never a file the folder's councils don't hold, like a prompt that isn't one.
  await write(f.pi, 'commit', 'Commit it.');
  await expect(f.files.save({ ...place, file: 'commit', text: council('Commit') })).rejects.toThrow(
    "commit.md isn't in that folder any more.",
  );
});

test("a new council starts from the template, in Visor's folder for the scope", async () => {
  const f = await fixture();

  expect(await f.files.create({ name: 'pair' })).toMatchObject({
    scope: 'global',
    folder: 'visor',
    path: join(f.visor, 'pair.md'),
    look: { description: 'Two independent reviews of the changes, checked by a third.' },
  });
  expect(await readFile(join(f.visor, 'pair.md'), 'utf8')).toBe(COUNCIL_TEMPLATE);
  expect(await f.files.create({ project: f.project, name: 'pair' })).toMatchObject({
    path: join(f.projectVisor, 'pair.md'),
  });
  await expect(f.files.create({ name: 'PAIR' })).rejects.toThrow('PAIR is already in that folder.');
  await expect(f.files.create({ project: f.root, name: 'pair' })).rejects.toThrow();
});

test('a save writes through a link, and a rename or delete moves only the link', async () => {
  const f = await fixture();
  const dotfiles = join(f.root, 'dotfiles');

  await write(dotfiles, 'review', CO_REVIEW);
  await mkdir(f.pi, { recursive: true });
  await symlink(join(dotfiles, 'review.md'), join(f.pi, 'review.md'));

  const place = { folder: 'pi', file: 'review' } as const;

  expect(await f.files.save({ ...place, text: council('New') })).toMatchObject({
    target: join(dotfiles, 'review.md'),
    look: { description: 'New' },
  });
  expect((await lstat(join(f.pi, 'review.md'))).isSymbolicLink()).toBe(true);
  expect(await readFile(join(dotfiles, 'review.md'), 'utf8')).toBe(council('New'));

  // A linked council goes by the link's name, as the catalog calls it.
  expect(await f.files.rename({ ...place, to: 'critic' })).toMatchObject({
    file: 'critic',
    name: 'critic',
  });
  expect(
    await loadCouncilCatalog({ piPrompts: f.pi, profileCouncils: f.visor }, {}, []),
  ).toMatchObject([{ name: 'critic', path: join(await realpath(dotfiles), 'review.md') }]);
  expect((await lstat(join(f.pi, 'critic.md'))).isSymbolicLink()).toBe(true);

  await f.files.remove({ folder: 'pi', file: 'critic' });
  expect(rows(await f.files.list())).toEqual([]);
  expect(await readFile(join(dotfiles, 'review.md'), 'utf8')).toBe(council('New'));
});

test('a rename stays in its subfolder and never lands on a name already there', async () => {
  const f = await fixture();

  await write(f.pi, 'co/co-review', CO_REVIEW);
  await write(f.pi, 'co/other');

  await expect(f.files.rename({ folder: 'pi', file: 'co/co-review', to: 'OTHER' })).rejects.toThrow(
    'OTHER is already in that folder.',
  );
  expect(await f.files.rename({ folder: 'pi', file: 'co/co-review', to: 'pair' })).toMatchObject({
    name: 'pair',
    file: 'co/pair',
    path: join(f.pi, 'co', 'pair.md'),
  });
});

test('checks text the way the catalog reads a file', () => {
  expect(checkCouncil('pair', COUNCIL_TEMPLATE)).toEqual({
    look: {
      description: 'Two independent reviews of the changes, checked by a third.',
      lineup: {
        mode: 'review',
        digest: true,
        workers: [{ id: 'w1', agent: 'Reviewer', count: 2 }],
        reviewers: [{ id: 'r1', agent: 'Reviewer', count: 1 }],
      },
    },
  });
  expect(checkCouncil('pair', '---\nbestOfN: [\n---\n')).toEqual({
    error: "Its front matter isn't valid YAML.",
  });
  expect(checkCouncil('pair', '---\ndescription: [\n---\n')).toEqual({
    error: "Its front matter isn't valid YAML.",
  });
  expect(checkCouncil('pair', `${COUNCIL_TEMPLATE}${'x'.repeat(64_000)}`)).toEqual({
    error: expect.stringContaining("It's over 64 KB"),
  });
});

test('a folder with more councils than Visor reads says so beside its files', async () => {
  const f = await fixture();

  for (let index = 0; index <= 100; index++) await write(f.visor, `c${index}`);

  const listed = await f.files.list();

  expect(listed.files).toHaveLength(100);
  expect(listed.limits).toEqual([
    {
      scope: 'global',
      folder: 'visor',
      path: f.visor,
      problem: expect.stringContaining('Visor reads up to 100 councils'),
    },
  ]);
});

test('two councils of one name in one folder: the one conversations get is the one that wins', async () => {
  const f = await fixture();

  await write(f.pi, 'a/dup', council('First'));
  await write(f.pi, 'b/dup', council('Second'));

  const [winner] = await loadCouncilCatalog({ piPrompts: f.pi, profileCouncils: f.visor }, {}, []);

  expect(rows(await f.files.list())).toEqual([
    'global pi a/dup replaced',
    'global pi b/dup replaces',
  ]);
  expect(winner).toMatchObject({ name: 'dup', description: 'Second' });
});
