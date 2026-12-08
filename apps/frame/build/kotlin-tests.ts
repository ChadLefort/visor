import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ANDROID = join(import.meta.dir, '../android');

// The JDK Gradle would run on: JAVA_HOME's, else the one on PATH. macOS has a `java` stub that
// only says no runtime is installed, so it has to answer.
const hasJdk = () => {
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin/java') : Bun.which('java');

  return Boolean(java && existsSync(java) && Bun.spawnSync([java, '-version']).exitCode === 0);
};

// Where the Android Gradle plugin looks for the SDK: local.properties, then the environment.
const sdkDir = () => {
  const properties = join(ANDROID, 'local.properties');

  const local = existsSync(properties)
    ? /^sdk\.dir=(.+)$/m.exec(readFileSync(properties, 'utf8'))?.[1]?.trim()
    : undefined;

  return local ?? process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
};

const missing = !hasJdk() ? 'JDK' : !existsSync(sdkDir() ?? '') ? 'Android SDK' : undefined;

if (missing) {
  // oxlint-disable-next-line visor/comments -- apps can't import tooling, so this repeats its SKIPPED
  // `skipped:` is the marker the test lanes report as a lane that didn't run.
  console.log(`Kotlin tests skipped: no ${missing} here.`);
  process.exit(0);
}

const code = await Bun.spawn(
  [join(ANDROID, 'gradlew'), '-p', ANDROID, '--console=plain', 'testReleaseUnitTest'],
  { stdio: ['inherit', 'inherit', 'inherit'] },
).exited;

process.exit(code);
