import {
  appendFile,
  chmod,
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rmdir,
  stat,
  writeFile,
} from 'node:fs/promises';
import { delimiter, isAbsolute, join, normalize } from 'node:path';

import { exists, inside, makePrivate, move, type Platform, type Profile, stamp } from './files';
import { MAC_APP_FOLDERS, PI_AGENT, PI_FOLDER, VISOR_PROFILE } from './layout';

export type Scenario = 'no-pi' | 'with-pi';

/** Where stashes and kept trials live. */
export const freshFolder = (home: string) => join(home, '.visor-fresh-user');

/** What a fresh user doesn't have. The Pi command is added for `no-pi`. */
const statePaths = (home: string, platform: Platform) =>
  [
    VISOR_PROFILE,
    '.cache/visor',
    PI_FOLDER,
    '.agents',
    ...(platform === 'darwin' ? MAC_APP_FOLDERS : []),
  ].map((path) => join(home, path));

const ownedFolder = async (folder: string) =>
  (await stat(folder).catch(() => undefined))?.uid === process.getuid?.();

const isCommand = async (file: string) => {
  const info = await stat(file).catch(() => undefined);

  return Boolean(info && !info.isDirectory() && info.mode & 0o111);
};

/** Every `pi` on the PATH in a folder this account owns, and only inside a pretend home. */
const piCommands = async (profile: Profile) => {
  const folders = [
    ...new Set(profile.path.split(delimiter).filter((folder) => isAbsolute(folder))),
  ];

  const found: string[] = [];

  for (const folder of folders.map((folder) => normalize(folder).replace(/\/$/, ''))) {
    const file = join(folder, 'pi');

    if (profile.practice && !inside(profile.home, file)) continue;

    if ((await ownedFolder(folder)) && (await isCommand(file)) && !found.includes(file))
      found.push(file);
  }

  return found;
};

export const currentStash = async (home: string) => {
  const names = await readdir(freshFolder(home)).catch((): string[] => []);
  const name = names.filter((entry) => entry.startsWith('stash-')).sort()[0];

  return name ? join(freshFolder(home), name) : undefined;
};

type Entry = { original: string; name: string };

const ITEM = /^item-\d+$/;

/** The manifest's lines, refusing any this tool wouldn't have written. */
const readManifest = async (folder: string): Promise<Entry[]> =>
  (await readFile(join(folder, 'manifest.tsv'), 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((line, index) => {
      const [original = '', name = '', ...rest] = line.split('\t');

      if (
        rest.length ||
        !isAbsolute(original) ||
        normalize(original) !== original ||
        !ITEM.test(name)
      )
        throw new Error(
          `Line ${index + 1} of ${folder}/manifest.tsv isn't one this tool wrote; nothing was changed.`,
        );

      return { original, name };
    });

const readScenario = async (folder: string) =>
  (await readFile(join(folder, 'scenario'), 'utf8').catch(() => 'unknown')).trim();

export const status = async (profile: Profile) => {
  const stash = await currentStash(profile.home);

  if (stash) {
    profile.say(`== stashed in ${stash} (${await readScenario(stash)})`);

    for (const { original, name } of await readManifest(stash))
      profile.say(
        `   ${(await exists(join(stash, name))) ? 'set aside' : 'already back'}: ${original}`,
      );

    profile.say('   run: bun run profile fresh restore');
  } else {
    profile.say('== nothing is stashed; this is your own setup.');
  }

  const kept = (await readdir(freshFolder(profile.home)).catch((): string[] => [])).filter((name) =>
    name.startsWith('trial-'),
  );

  for (const name of kept.sort())
    profile.say(`   kept trial: ${join(freshFolder(profile.home), name)}`);
};

const PI_FILES = ['auth.json', 'models.json'];

// A plain Pi: the sign-ins and custom models, none of the extensions or settings.
const leavePlainPi = async (profile: Profile, setAside: string | undefined) => {
  if (!setAside) {
    profile.say('   there was no ~/.pi to take sign-ins from.');

    return;
  }

  const agent = join(profile.home, PI_AGENT);

  await mkdir(agent, { recursive: true, mode: 0o700 });

  for (const file of PI_FILES) {
    if (!(await exists(join(setAside, 'agent', file)))) continue;

    await copyFile(join(setAside, 'agent', file), join(agent, file));
    await chmod(join(agent, file), 0o600);
    profile.say(`   left for Pi: ~/${PI_AGENT}/${file}`);
  }
};

const itemFor = (entries: Entry[], original: string) =>
  entries.find((entry) => entry.original === original)?.name;

export const stash = async (profile: Profile, scenario: Scenario) => {
  if (await currentStash(profile.home))
    throw new Error('Something is already stashed. Run: bun run profile fresh restore');

  await profile.visor.stop();

  const folder = join(freshFolder(profile.home), `stash-${stamp(profile.now())}`);

  await makePrivate(profile, folder);
  await writeFile(join(folder, 'scenario'), `${scenario}\n`);
  await writeFile(join(folder, 'manifest.tsv'), '');

  const paths = [
    ...statePaths(profile.home, profile.platform),
    ...(scenario === 'no-pi' ? await piCommands(profile) : []),
  ];

  const entries: Entry[] = [];

  for (const original of paths) {
    if (!(await exists(original))) continue;

    const name = `item-${String(entries.length + 1).padStart(2, '0')}`;

    // Written before the move, so a stash that stops here is still undone by restore.
    await appendFile(join(folder, 'manifest.tsv'), `${original}\t${name}\n`);
    entries.push({ original, name });
    await move(profile, original, join(folder, name));
    profile.say(`   set aside: ${original}`);
  }

  if (scenario === 'with-pi') {
    const pi = itemFor(entries, join(profile.home, PI_FOLDER));

    await leavePlainPi(profile, pi && join(folder, pi));
  }

  profile.say(`== ready: this machine now looks like one that has never run Visor (${scenario}).`);
  profile.say(
    profile.platform === 'darwin'
      ? '   Open Visor and go through first launch.'
      : '   Start Visor (systemctl --user start visor, or the app) and go through first launch.',
  );
  profile.say(
    '   Not reset: your gh, jira, Claude Code and Codex logins, your shell profile and your Keychain.',
  );
  profile.say('   When you are done: bun run profile fresh restore');
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readJson = async (file: string) => JSON.parse(await readFile(file, 'utf8')) as unknown;

/**
 * A sign-in can renew its tokens during the trial, which leaves the copy set aside out of date.
 * Providers in both files take the trial's entry, so nothing asks you to sign in again.
 */
const carrySignIns = async (profile: Profile, yours: string, trial: string) => {
  if (!(await exists(yours)) || !(await exists(trial))) return;

  const [mine, theirs] = await Promise.all([readJson(yours), readJson(trial)]).catch(() => []);

  if (!isRecord(mine) || !isRecord(theirs)) {
    profile.say(
      "   renewed sign-ins couldn't be carried back; a provider may ask you to sign in again.",
    );

    return;
  }

  const renewed = Object.keys(mine).filter(
    (name) => Object.hasOwn(theirs, name) && !Bun.deepEquals(theirs[name], mine[name]),
  );

  if (!renewed.length) return;

  for (const name of renewed) mine[name] = theirs[name];

  const temporary = `${yours}.fresh-user`;

  await writeFile(temporary, JSON.stringify(mine, null, 2), { mode: 0o600 });
  await rename(temporary, yours);
  profile.say(`   carried renewed sign-ins back for: ${renewed.sort().join(', ')}`);
};

const putBack = async (profile: Profile, stashed: string, trial: string, entries: Entry[]) => {
  // Only what is still set aside is touched, so a restore that stopped half way can run again.
  for (const { original, name } of entries) {
    if (!(await exists(join(stashed, name)))) continue;

    if (await exists(original)) {
      await move(profile, original, join(trial, name));
      profile.say(`   kept the trial's: ${original}`);
    }

    await move(profile, join(stashed, name), original);
    profile.say(`   put back: ${original}`);
  }
};

export const restore = async (profile: Profile) => {
  const stashed = await currentStash(profile.home);

  if (!stashed) throw new Error('Nothing is stashed.');

  const entries = await readManifest(stashed);

  const stopped = await profile.visor.stop();

  const trial = join(freshFolder(profile.home), `trial-${stamp(profile.now())}`);

  try {
    await makePrivate(profile, trial);
    await putBack(profile, stashed, trial, entries);
  } catch (error) {
    // Half put back isn't a setup to run Visor on; nothing has been deleted.
    throw new Error(
      `${error instanceof Error ? error.message : String(error)} Visor was left stopped. Nothing was deleted: what isn't back yet is still in ${stashed}, and what the trial made is in ${trial}.`,
      { cause: error },
    );
  }

  const pi = itemFor(entries, join(profile.home, PI_FOLDER));

  if ((await readScenario(stashed)) === 'with-pi' && pi)
    await carrySignIns(
      profile,
      join(profile.home, PI_AGENT, 'auth.json'),
      join(trial, pi, 'agent/auth.json'),
    );

  await move(profile, join(stashed, 'manifest.tsv'), join(trial, 'manifest.tsv'));

  if (await exists(join(stashed, 'scenario')))
    await move(profile, join(stashed, 'scenario'), join(trial, 'scenario'));

  await rmdir(stashed).catch(() =>
    profile.say(`   ${stashed} still has files in it; look before removing it.`),
  );

  await profile.visor.start(stopped);
  profile.say('== your own setup is back.');
  profile.say(`   What the trial created is in ${trial}`);
  profile.say('   Delete it yourself when you no longer want it.');
};
