import { dlopen, FFIType, ptr } from 'bun:ffi';

import type { Scheme } from '@visor/shared/appearance/themes';

const CORE_FOUNDATION = '/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation';
const UTF8 = 0x08_00_01_00;

// oxlint-disable-next-line visor/comments -- how macOS keeps its scheme
// macOS sets AppleInterfaceStyle only while it's dark.
const isDark = () => {
  const { symbols } = dlopen(CORE_FOUNDATION, {
    CFStringCreateWithCString: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.u32],
      returns: FFIType.ptr,
    },
    CFPreferencesCopyAppValue: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr },
  });

  const string = (text: string) =>
    symbols.CFStringCreateWithCString(null, ptr(Buffer.from(`${text}\0`)), UTF8);

  return (
    symbols.CFPreferencesCopyAppValue(
      string('AppleInterfaceStyle'),
      string('kCFPreferencesCurrentApplication'),
    ) !== null
  );
};

export const systemScheme = (
  platform: NodeJS.Platform = process.platform,
  dark: () => boolean = isDark,
): Scheme => {
  if (platform !== 'darwin') return 'dark';

  try {
    return dark() ? 'dark' : 'light';
  } catch {
    return 'dark';
  }
};
