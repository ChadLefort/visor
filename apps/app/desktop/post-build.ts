import { chmodSync, copyFileSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';

import { RELEASE_VERSION } from '@visor/shared/build/build-version';
import { bundleLayout, LINUX_BUILD } from '@visor/shared/build/desktop-runtime';
import * as z from 'zod/mini';

import { BUILD_COMMIT_VARIABLE, handedCommit, recordBuildVersion } from './build-version';
import { keepEnglishPaks } from './cef-locales';
import { compileLauncher } from './compile-launcher';
import { keepText } from './electrobun/kept-text';
import { readBuild, recordedRuntime, recordRuntime, verifyRuntimeBytes } from './runtime-integrity';
import { BUILD, STAGED } from './stage-layout';

const build = process.env.ELECTROBUN_BUILD_DIR;

if (
  !build ||
  !isAbsolute(build) ||
  process.env.ELECTROBUN_OS !== 'linux' ||
  process.env.ELECTROBUN_ARCH !== 'x64'
) {
  throw new Error('Native runtime replacement requires an explicit Linux x64 build.');
}

const layout = bundleLayout('linux-x64');

const project = realpathSync(process.cwd());
const local = relative(project, realpathSync(build));

if (!local.startsWith(`${BUILD}${sep}`) || local.split(sep).includes('..')) {
  throw new Error('Native build directory escapes the isolated project.');
}

const app = join(build, LINUX_BUILD.bundle);

const binaries = join(app, layout.binaries);
const resources = join(app, layout.resources);
const runtime = join(project, STAGED.runtime, 'bun');

if (!lstatSync(runtime).isFile() || lstatSync(runtime).isSymbolicLink()) {
  throw new Error('Staged Bun must be a regular executable.');
}

const record = await recordedRuntime(join(project, STAGED.runtime));

verifyRuntimeBytes(readFileSync(runtime), record);

if ((await readBuild(resources)).mainProcess !== 'bun') {
  throw new Error('Native build does not select Bun.');
}

const ReleasePackageSchema = z.object({ version: z.string().check(z.regex(RELEASE_VERSION)) });

const pkg = ReleasePackageSchema.safeParse(
  JSON.parse(readFileSync(join(project, 'package.json'), 'utf8')),
);

if (!pkg.success) {
  throw new Error("The app's package.json has no release version.");
}

const visorBuild = {
  version: pkg.data.version,
  commit: handedCommit(process.env[BUILD_COMMIT_VARIABLE]),
};

copyFileSync(runtime, join(binaries, 'bun'));
chmodSync(join(binaries, 'bun'), 0o755);
// Ours in place of Electrobun's: Bun starts without reading a .env, in a known environment.
await compileLauncher(join(project, 'desktop/launcher.c'), join(binaries, 'launcher'));
chmodSync(join(binaries, 'launcher'), 0o755);
await keepText(app);

await keepEnglishPaks(join(binaries, 'cef/locales'));

await recordBuildVersion(resources, visorBuild);
await recordRuntime(resources, record);
verifyRuntimeBytes(readFileSync(join(binaries, 'bun')), record);
