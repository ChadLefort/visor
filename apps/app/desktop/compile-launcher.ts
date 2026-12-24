import { capture } from '../src/lib/processes/capture';
import { adHocSign } from './codesign';
import { SYSTEM_PATH } from './identity';

const COMPILER = process.platform === 'darwin' ? '/usr/bin/clang' : '/usr/bin/cc';

const compile = async (source: string, destination: string, flags: string[]) => {
  const { code, stderr } = await capture(
    [COMPILER, ...flags, '-Wall', '-Wextra', '-Werror', '-O2', source, '-o', destination],
    { env: { PATH: SYSTEM_PATH, LANG: 'en_US.UTF-8' } },
  );

  if (code !== 0) {
    throw new Error(`Native compilation failed: ${stderr.slice(0, 2000)}`);
  }
};

export const compileLauncher = (source: string, destination: string) =>
  compile(source, destination, [
    '-std=c11',
    ...(process.platform === 'darwin' ? ['-framework', 'CoreFoundation'] : []),
  ]);

// macOS grants notification permission only to code signed with the bundle's own identifier.
export const compileNotifier = async (source: string, destination: string, identifier: string) => {
  await compile(source, destination, [
    '-fobjc-arc',
    '-fblocks',
    '-mmacosx-version-min=11.0',
    '-framework',
    'Foundation',
    '-framework',
    'UserNotifications',
    '-framework',
    'Network',
  ]);

  await adHocSign(destination, 'the notifier', ['--identifier', identifier]);
};
