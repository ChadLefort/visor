import { dlopen, FFIType } from 'bun:ffi';

import { loadObjc, OBJC_LIBRARY } from './objc';

// oxlint-disable-next-line visor/comments
// WebKit docks Web Inspector across the inspected view's superview, a tab's whole window. This
// default sets where it opens; the argument domain outranks the saved value and lives only in memory.
const STARTS_ATTACHED = '__WebInspectorPageGroupLevel1__.WebKit2InspectorStartsAttached';

const load = () => {
  const { name, selector, findClass, send } = loadObjc();

  const withObject = dlopen(OBJC_LIBRARY, {
    objc_msgSend: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.ptr },
  });

  const withBool = dlopen(OBJC_LIBRARY, {
    objc_msgSend: { args: [FFIType.ptr, FFIType.ptr, FFIType.bool], returns: FFIType.ptr },
  });

  const withPair = dlopen(OBJC_LIBRARY, {
    objc_msgSend: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr],
      returns: FFIType.void,
    },
  });

  const string = (text: string) =>
    withObject.symbols.objc_msgSend(
      findClass('NSString'),
      selector('stringWithUTF8String:'),
      name(text),
    );

  return () => {
    const defaults = send(findClass('NSUserDefaults'), selector('standardUserDefaults'));

    const domain = string('NSArgumentDomain');

    const merged = withObject.symbols.objc_msgSend(
      findClass('NSMutableDictionary'),
      selector('dictionaryWithDictionary:'),
      withObject.symbols.objc_msgSend(defaults, selector('volatileDomainForName:'), domain),
    );

    const no = withBool.symbols.objc_msgSend(
      findClass('NSNumber'),
      selector('numberWithBool:'),
      false,
    );

    withPair.symbols.objc_msgSend(
      merged,
      selector('setObject:forKey:'),
      no,
      string(STARTS_ATTACHED),
    );
    withPair.symbols.objc_msgSend(defaults, selector('setVolatileDomain:forName:'), merged, domain);
  };
};

export const detachWebInspector = (
  platform: NodeJS.Platform = process.platform,
  runtime: () => () => void = load,
) => {
  if (platform !== 'darwin') return false;

  try {
    runtime()();

    return true;
  } catch (error) {
    console.error(
      `Web Inspector docks into the window. ${error instanceof Error ? error.message : 'macOS refused it.'}`,
    );

    return false;
  }
};
