import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { ROOT } from '../repo';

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
