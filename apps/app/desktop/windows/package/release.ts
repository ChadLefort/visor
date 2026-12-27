import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { sha256 } from '@visor/app/desktop/runtime-integrity';
import { hutchHome } from '@visor/app/desktop/stage-cache';
import { RELEASE } from '@visor/app/desktop/stage-layout';
import packageJson from '@visor/app/package.json';
import { ONE_DARK } from '@visor/shared/appearance/themes';
import { windowsZipName } from '@visor/shared/build/desktop-runtime';

import { appIco } from '../icon/ico';
import { LINUX_BUILD_FILE } from '../wsl/linux-build';
import { ICON_FILE, OUTPUT } from './layout';
import { packedLinuxBuild } from './packed-linux-build';
import { silentInstall } from './silent-installer';

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('Electrobun builds the Windows app only on Windows x64.');
}

const project = resolve(import.meta.dir, '..');
const app = resolve(project, '../..');
const release = join(app, RELEASE);
const { version } = packageJson;

const build = await packedLinuxBuild(release, version);

await rm(join(project, OUTPUT.root), { recursive: true, force: true });
await Bun.write(join(project, OUTPUT.stage, LINUX_BUILD_FILE), JSON.stringify(build));
await Bun.write(join(project, OUTPUT.stage, ICON_FILE), appIco(ONE_DARK.accent));

// oxlint-disable-next-line visor/comments -- Electrobun zips with Windows PowerShell, which finds none of its own modules on PowerShell 7's path
const { PSModulePath: _, ...environment } = process.env;

const electrobun = Bun.spawn(
  [
    process.execPath,
    '--no-env-file',
    join(app, '../../node_modules/electrobun/bin/electrobun.cjs'),
    'build',
    '--env=stable',
  ],
  {
    cwd: project,
    env: { ...environment, HUTCH_HOME: hutchHome },
    stdout: 'inherit',
    stderr: 'inherit',
  },
);

if ((await electrobun.exited) !== 0) throw new Error('Building the Windows app failed.');

const artifacts = join(project, OUTPUT.artifacts);

const [setup, ...others] = new Bun.Glob('*-Setup.zip').scanSync({
  cwd: artifacts,
  absolute: true,
});

if (!setup || others.length) throw new Error('Electrobun should make one Setup zip.');

const files = {
  [windowsZipName(version)]: await Bun.file(setup).bytes(),
  ...(await silentInstall(artifacts, version)),
};

for (const [name, bytes] of Object.entries(files)) {
  await Bun.write(join(release, name), bytes);
  // oxlint-disable-next-line visor/comments -- sha256sum and shasum skip lines that start with #
  await Bun.write(
    join(release, `${name}.sha256`),
    `# Installs ${Object.values(build.sha256).join(' ')}\n${sha256(bytes)}  ${name}\n`,
  );
  console.log(`Packed ${name}, ${Math.round(bytes.length / 1e6)} MB.`);
}
