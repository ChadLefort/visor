import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { ROOT } from '../repo';
import { exitOnSignal } from './xcode';

// oxlint-disable-next-line visor/comments -- SwiftUI builds its accessibility elements for clients in other processes
// The Mac app's editor check (apps/macos/VisorMac/Bench/EditorCheck.swift) clicks and types in itself, but it can't
// reach SwiftUI's accessibility elements or capture its window as the window server shows it, so it asks for both
// in files beside its report: `<out>.find` for a control to find or press, `<out>.shot` for a capture.

const HELPER = join(ROOT, 'tooling/ios/editor-check.swift');

const run = (command: string[]) => {
  const ran = Bun.spawnSync(command, { stdout: 'pipe', stderr: 'pipe' });

  return { ok: ran.exitCode === 0, text: ran.stdout.toString().trim() };
};

export const buildEditorCheckHelper = (scratch: string) => {
  const helper = join(scratch, 'editor-check');

  const built = Bun.spawnSync(['swiftc', '-O', HELPER, '-o', helper], {
    stdout: 'pipe',
    stderr: 'pipe',
  });

  if (built.exitCode !== 0) {
    throw new Error(`The editor check's helper didn't build: ${built.stderr.toString()}`);
  }

  return helper;
};

const NOT_TRUSTED =
  "macOS doesn't allow whatever started the bench to control other apps (Accessibility, in System Settings under Privacy & Security), which the check needs to find and press controls.";

export const editorCheckBlocked = (helper: string) =>
  run([helper, 'trusted']).ok ? undefined : NOT_TRUSTED;

export const screenRoom = (helper: string) => {
  const { ok, text } = run([helper, 'screen']);

  if (!ok) throw new Error('No display to size the window for.');

  const [width, height] = text.split(' ').map(Number);

  return { width, height };
};

export const frontmostApp = (helper: string) => run([helper, 'front']).text;

export const restoreFront = (helper: string, pid: string) => run([helper, 'restore', pid]);

const answerFind = async (helper: string, out: string, pid: string) => {
  const [verb = '', ...rest] = (await Bun.file(`${out}.find`).text()).trim().split(' ');
  const bounds = rest.slice(0, 4);
  const name = rest.slice(4).join(' ');
  const found = run([helper, verb, pid, name, ...bounds]);

  await Bun.write(`${out}.found.tmp`, found.ok ? found.text : 'none');
  rmSync(`${out}.find`);
  renameSync(`${out}.found.tmp`, `${out}.found`);
};

const answerShot = async (out: string) => {
  const [window = '', picture = ''] = (await Bun.file(`${out}.shot`).text()).trim().split(' ');

  run(['screencapture', '-x', '-o', '-l', window, picture]);
  rmSync(`${out}.shot`);
};

/** Answers the check's requests until `exited` settles. */
export const serveEditorCheck = async (helper: string, out: string, exited: Promise<unknown>) => {
  let running = true;

  void exited.then(() => {
    running = false;
  });

  while (running) {
    const pid = existsSync(`${out}.pid`) ? (await Bun.file(`${out}.pid`).text()).trim() : undefined;

    if (pid && existsSync(`${out}.find`)) await answerFind(helper, out, pid);

    if (existsSync(`${out}.shot`)) await answerShot(out);

    await Bun.sleep(50);
  }
};

const USAGE =
  'Usage: bun tooling/ios/editor-check.ts --app VisorMac.app [--server origin] --out file [--window 1440x900] [--folder name --files a,b]';

// Runs the check alone, in a VisorMac.app already built, against a demo started with --code-files.
if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      app: { type: 'string' },
      server: { type: 'string' },
      out: { type: 'string' },
      window: { type: 'string', default: '1440x900' },
      folder: { type: 'string' },
      files: { type: 'string' },
    },
  });

  if (!values.app || !values.out) {
    console.error(USAGE);
    process.exit(2);
  }

  const scratch = `${values.out}.helper`;

  rmSync(scratch, { recursive: true, force: true });
  Bun.spawnSync(['mkdir', '-p', scratch]);

  const helper = buildEditorCheckHelper(scratch);
  const blocked = editorCheckBlocked(helper);

  if (blocked) {
    rmSync(scratch, { recursive: true, force: true });
    console.error(`The editor check was skipped: ${blocked}`);
    process.exit(1);
  }

  const front = frontmostApp(helper);

  const app = Bun.spawn(
    [
      'open',
      '-n',
      '-W',
      '-a',
      values.app,
      '--args',
      // Without one, the app signs in to the backend its payload launches, as it does when installed.
      ...(values.server ? ['-VisorServer', values.server] : []),
      '-VisorBench',
      // Opening files in one folder only, as on a backend that must stay as it is.
      ...(values.folder && values.files
        ? ['editor-look', '-VisorBenchFolder', values.folder, '-VisorBenchFiles', values.files]
        : ['editor']),
      '-VisorBenchOut',
      values.out,
      '-captureFrame',
      values.window,
      '-ApplePersistenceIgnoreState',
      'YES',
    ],
    { stdout: 'ignore', stderr: 'ignore' },
  );

  const out = values.out;

  const cleanUp = () => {
    if (existsSync(`${out}.pid`)) run(['kill', readFileSync(`${out}.pid`, 'utf8').trim()]);

    restoreFront(helper, front);
    rmSync(scratch, { recursive: true, force: true });
  };

  // oxlint-disable-next-line visor/comments -- open launches the app outside this process tree
  // The app isn't this process's child, so a signal that ends the check has to quit it and give the front back too.
  exitOnSignal(cleanUp);

  try {
    await Promise.all([app.exited, serveEditorCheck(helper, out, app.exited)]);
  } finally {
    cleanUp();
  }

  const report: unknown = await Bun.file(values.out).json();

  console.log(JSON.stringify(report, null, 2));

  if (typeof report === 'object' && report !== null && 'failure' in report) process.exit(1);
}
