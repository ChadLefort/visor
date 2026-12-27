import { copyFile, rm } from 'node:fs/promises';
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

const [setup, ...others] = new Bun.Glob('*-Setup.zip').scanSync({
  cwd: join(project, OUTPUT.artifacts),
  absolute: true,
});

if (!setup || others.length) throw new Error('Electrobun should make one Setup zip.');

const name = windowsZipName(version);
const zip = join(release, name);

await copyFile(setup, zip);

// oxlint-disable-next-line visor/comments -- sha256sum and shasum skip lines that start with #
await Bun.write(
  `${zip}.sha256`,
  `# Installs ${Object.values(build.sha256).join(' ')}\n${sha256(await Bun.file(zip).bytes())}  ${name}\n`,
);
console.log(`Packed ${zip}, ${Math.round(Bun.file(zip).size / 1e6)} MB.`);
