import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * `bun run --cwd apps/frame release:apk`: the frame's app for a release, signed with the frame's
 * release key, as `android/build/release/Visor-Frame-<version>.apk` with its `.sha256` beside it.
 * The version is the app's (apps/app/package.json), as the release's tag and DMG have it, and the
 * Android version code comes from it; Settings, Frame shows the version itself. It never signs a release with the debug key: without
 * VISOR_FRAME_KEYSTORE and VISOR_FRAME_KEYSTORE_PASS it stops.
 */
const FRAME = join(import.meta.dir, '..');
const ANDROID = join(FRAME, 'android');
const OUTPUT = join(ANDROID, 'build/release');

const pkg: unknown = await Bun.file(join(FRAME, '../app/package.json')).json();

const rawVersion =
  typeof pkg === 'object' && pkg !== null && 'version' in pkg ? pkg.version : undefined;

const parts = typeof rawVersion === 'string' ? /^(\d+)\.(\d+)\.(\d+)$/.exec(rawVersion) : null;

if (!parts) {
  throw new Error(`apps/app/package.json's version isn't major.minor.patch: ${String(rawVersion)}`);
}

const version = parts[0];

const [major, minor, patch] = parts.slice(1).map(Number);
// Each release's code is above the last's, and above 1, which a frame built by hand has.
const versionCode = (major ?? 0) * 10_000 + (minor ?? 0) * 100 + (patch ?? 0);

const keystore = process.env.VISOR_FRAME_KEYSTORE;

if (!keystore || !process.env.VISOR_FRAME_KEYSTORE_PASS) {
  throw new Error(
    'A release APK is signed with the frame release key: set VISOR_FRAME_KEYSTORE and VISOR_FRAME_KEYSTORE_PASS (and VISOR_FRAME_KEY_ALIAS and VISOR_FRAME_KEY_PASS when they differ).',
  );
}

if (!(await Bun.file(keystore).exists())) {
  throw new Error('VISOR_FRAME_KEYSTORE names a file that does not exist.');
}

console.log(`Building Visor Frame ${version} (version code ${versionCode})…`);

const gradle = Bun.spawn(
  [
    join(ANDROID, 'gradlew'),
    '-p',
    ANDROID,
    '--console=plain',
    'testReleaseUnitTest',
    'assembleRelease',
  ],
  {
    env: { ...process.env, VERSION_CODE: String(versionCode), VERSION_NAME: parts[0] },
    stdio: ['inherit', 'inherit', 'inherit'],
  },
);

if ((await gradle.exited) !== 0) throw new Error('The Gradle build failed.');

const name = `Visor-Frame-${version}.apk`;
const apk = join(OUTPUT, name);

await rm(OUTPUT, { recursive: true, force: true });
await mkdir(OUTPUT, { recursive: true });
await copyFile(join(ANDROID, 'build/visor-frame.apk'), apk);

const digest = createHash('sha256')
  .update(await readFile(apk))
  .digest('hex');

await writeFile(`${apk}.sha256`, `${digest}  ${name}\n`);
console.log(JSON.stringify({ package: apk, sha256: digest, versionCode }));
