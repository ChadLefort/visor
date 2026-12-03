import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import * as z from 'zod/mini';

import { strictArguments } from '~/server/cli/arguments';

import { openOwnedStore, withPinnedProfile } from './owned-store';

const databaseHelp = `Visor database tools

Usage: bun run db:generate [drizzle-kit generate options, e.g. --custom --name NAME]
       bun run db:check
       bun run db:migrate PATH
       bun run db:studio PATH        (or VISOR_STUDIO_DATABASE=PATH bun run db:studio)

  generate  Writes a migration for what changed in the schema, then the list the app embeds.
  check     Checks the migration history is consistent.
  migrate   Runs the app's embedded migrations on the database at PATH, as opening it does.
  studio    Opens Drizzle Studio on the database at PATH, on 127.0.0.1 only. Studio can change
            and delete data, so point it at a copy unless you mean to edit the real thing.

Migrate and Studio hold the database's lock while they run, so they refuse a database a running
backend owns (stop it first with bun run backend:stop), and a backend can't start meanwhile.
There's no push: every schema change goes through a generated migration.
`;

const root = resolve(import.meta.dir, '../../..');
const migrations = join(root, 'src/server/database/migrations');
// oxlint-disable-next-line visor/comments
// Packages install at the top of the workspace, two directories above the app.
const drizzleKit = join(root, '../../node_modules/drizzle-kit/bin.cjs');

class DatabaseCliError extends Error {}

const runDrizzleKit = async (args: string[], studioDatabase?: string, signal?: AbortSignal) => {
  const env = { ...process.env };

  // drizzle.config.ts reads the database from here, and only Studio is given one.
  delete env.VISOR_STUDIO_DATABASE;

  if (studioDatabase) env.VISOR_STUDIO_DATABASE = studioDatabase;

  const child = Bun.spawn([process.execPath, drizzleKit, ...args], {
    cwd: root,
    env,
    stdio: ['inherit', 'inherit', 'inherit'],
  });

  // Losing the file's lock ends it, since another backend may own the file by then.
  const stop = () => child.kill();

  signal?.addEventListener('abort', stop, { once: true });

  try {
    if ((await child.exited) !== 0) throw new DatabaseCliError(`drizzle-kit ${args[0]} failed.`);
  } finally {
    signal?.removeEventListener('abort', stop);
  }

  signal?.throwIfAborted();
};

const JournalSchema = z.object({ entries: z.array(z.unknown()) });

const JournalEntrySchema = z.object({ tag: z.string().check(z.regex(/^\d{4}_\w+$/)) });

const journalTags = async () => {
  const journal = JournalSchema.safeParse(
    await Bun.file(join(migrations, 'meta/_journal.json')).json(),
  );

  if (!journal.success) throw new DatabaseCliError('The migration journal is unreadable.');

  return journal.data.entries.map((entry) => {
    const parsed = JournalEntrySchema.safeParse(entry);

    if (!parsed.success) {
      throw new DatabaseCliError('The migration journal has an unexpected entry.');
    }

    return parsed.data.tag;
  });
};

export const embeddedSource = (tags: string[]) => {
  const name = (tag: string) => `migration${tag.slice(0, 4)}`;

  const imports = tags.map(
    (tag) => `import ${name(tag)} from './${tag}.sql' with { type: 'text' };`,
  );

  const entries = tags.map((tag) => `  ['${tag}', ${name(tag)}],`);

  return `// Written by \`bun run db:generate\` from meta/_journal.json; don't edit it.
${imports.join('\n')}

export const migrationFiles = new Map<string, string>([
${entries.join('\n')}
]);
`;
};

const generate = async (args: string[]) => {
  await runDrizzleKit(['generate', ...args]);
  await Bun.write(join(migrations, 'embedded.ts'), embeddedSource(await journalTags()));
};

const ONE_PATH = 'Give one database path. Use --help for accepted arguments.';

const databasePath = (args: string[]) => {
  const { positionals } = strictArguments({
    args,
    options: {},
    invalid: ONE_PATH,
    positionals: true,
    error: DatabaseCliError,
  });

  const [path, ...rest] = positionals;

  if (!path || rest.length || path.startsWith('-')) throw new DatabaseCliError(ONE_PATH);

  const database = resolve(path);

  if (!existsSync(database)) throw new DatabaseCliError(`No database at ${database}.`);

  return database;
};

const lockHeld = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ELOCKED';

const owned = async <T>(work: () => Promise<T>) => {
  try {
    return await work();
  } catch (error) {
    if (lockHeld(error)) {
      throw new DatabaseCliError(
        'A running backend owns this database. Stop it first with bun run backend:stop.',
      );
    }

    throw error;
  }
};

const migrate = async (args: string[]) => {
  const database = databasePath(args);

  await owned(async () => {
    const store = await openOwnedStore({ database });

    await store.close();
  });
  console.log(`Migrated ${database}.`);
};

const studio = async (args: string[]) => {
  const fromEnvironment = process.env.VISOR_STUDIO_DATABASE;
  const database = databasePath(args.length || !fromEnvironment ? args : [fromEnvironment]);

  console.log('Drizzle Studio can change and delete data in this database.');
  await owned(() =>
    withPinnedProfile({ database }, (profile) =>
      // A file URL, not the path: the driver decodes `%` in a path, which could name another file.
      runDrizzleKit(
        ['studio', '--host', '127.0.0.1'],
        pathToFileURL(profile.path).href,
        profile.signal,
      ),
    ),
  );
};

export const runDatabaseCli = async (args: string[]) => {
  const [command, ...rest] = args;

  if (!command || command === '--help') {
    console.log(databaseHelp);

    return;
  }

  if (command === 'generate') return generate(rest);

  if (command === 'check') return runDrizzleKit(['check', ...rest]);

  if (command === 'migrate') return migrate(rest);

  if (command === 'studio') return studio(rest);

  throw new DatabaseCliError('Unknown database command. Use --help for accepted arguments.');
};

if (import.meta.main) {
  try {
    await runDatabaseCli(process.argv.slice(2));
  } catch (error) {
    console.error(
      error instanceof DatabaseCliError
        ? error.message
        : 'Database command failed. Check the path is a private Visor profile database.',
    );
    process.exitCode = 1;
  }
}
