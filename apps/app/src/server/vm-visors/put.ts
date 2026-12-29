import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { singleQuote } from '@visor/shared/terminal/shell-quote';
import type { Vm, VmSetupStep } from '@visor/shared/vms/vm-protocol';

import { namedCli } from '~/server/cli/executable';
import type { GivenSkills } from '~/server/skills/given-skills';

const LAUNCHER = `#!/bin/sh
root="$HOME/.visor-vm"
exec "$root/visor/bun" --no-install "$root/cli/visor.js" "$@"`;

const LAUNCH = `printf '%s\\n' ${singleQuote(LAUNCHER)} > "$root/next/visor" && chmod 755 "$root/next/visor"`;

const MARKERS = { visor: 'version', cli: 'cli-version', skills: 'skills-version' };

// oxlint-disable-next-line visor/comments -- Visor answers until it has closed, so the next start would take the old one for its own
/** Stops the VM's Visor and waits until it's gone, giving it 10 seconds to close by itself. */
export const stopVisor = `pid="$(cat "$root/pid" 2>/dev/null || true)"
runs() { [ -n "$pid" ] && grep -qs guest-serve "/proc/$pid/cmdline"; }
if runs; then kill -TERM "$pid" || true; fi
for _ in $(seq 1 100); do runs || break; sleep 0.1; done
if runs; then kill -KILL "$pid" || true; fi`;

type Part = {
  name: keyof typeof MARKERS;
  version: string;
  contents: () => Promise<Blob>;
  inFolder?: boolean;
  after?: string;
};

const unpack = ({ name, inFolder, after = '' }: Part) => `set -e
root="$HOME/.visor-vm"
mkdir -p "$root"
rm -rf "$root/next" && mkdir "$root/next"
tar -xzf - -C "$root/next"${inFolder ? ' --strip-components=1' : ''}
${after}
${name === 'skills' ? '' : stopVisor}
rm -rf "$root/${name}" && mv "$root/next" "$root/${name}"`;

export type RunIn = (vm: Vm, command: string, stdin?: Blob | 'ignore') => Promise<string>;

export type OnStep = (step: VmSetupStep) => void;

const put = async (run: RunIn, vm: Vm, part: Part, onStep: OnStep) => {
  const { name, version, contents } = part;
  const marker = `"$HOME/.visor-vm/${MARKERS[name]}"`;
  const installed = await run(vm, `cat ${marker} 2>/dev/null || true`);

  if (installed === version) return;

  onStep('installing');

  await run(vm, unpack(part), await contents());
  await run(vm, `printf %s ${singleQuote(version)} > ${marker}`);
};

const packed = async (directory: string) => {
  const tar = Bun.spawn(['tar', '--no-xattrs', '-czf', '-', '-C', directory, '.'], {
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const [contents, code] = await Promise.all([new Response(tar.stdout).blob(), tar.exited]);

  if (code !== 0) throw new Error(`tar stopped with ${code}.`);

  return contents;
};

export const installVisor = (
  run: RunIn,
  vm: Vm,
  { path, version }: { path: string; version: string },
  onStep: OnStep,
) =>
  put(
    run,
    vm,
    { name: 'visor', version, contents: async () => Bun.file(path), inFolder: true },
    onStep,
  );

export const installOwnCli = async (run: RunIn, vm: Vm, onStep: OnStep) => {
  const named = namedCli();
  const bundle = `${named}-bundle`;
  const script = Bun.file(join(bundle, 'visor.js'));

  if (!named || !(await script.exists())) return;

  const version = `${script.lastModified}-${script.size}`;
  const contents = () => packed(bundle);

  await put(run, vm, { name: 'cli', version, contents, after: LAUNCH }, onStep);
};

const packedSkills = async ({ files }: GivenSkills) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-vm-skills-'));

  try {
    for (const { path, mode, contents } of files) {
      const target = join(directory, path);

      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, contents, { mode });
    }

    return await packed(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

export const installSkills = (run: RunIn, vm: Vm, skills: GivenSkills, onStep: OnStep) =>
  put(
    run,
    vm,
    { name: 'skills', version: skills.version, contents: () => packedSkills(skills) },
    onStep,
  );
