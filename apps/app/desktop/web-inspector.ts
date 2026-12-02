import { dlopen, FFIType, ptr } from 'bun:ffi';

// oxlint-disable-next-line visor/comments
// WebKit docks Web Inspector across the bottom of the inspected view's superview, which for a browser
// tab is the window's whole content view. WebKit reads where it opens from this default. The argument
// domain outranks the value the inspector saves when docked, and lives only in memory.
const STARTS_ATTACHED = '__WebInspectorPageGroupLevel1__.WebKit2InspectorStartsAttached';

const load = () => {
  const library = '/usr/lib/libobjc.A.dylib';

  const objc = dlopen(library, {
    objc_getClass: { args: [FFIType.ptr], returns: FFIType.ptr },
    sel_registerName: { args: [FFIType.ptr], returns: FFIType.ptr },
    objc_msgSend: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr },
  });

  const withObject = dlopen(library, {
    objc_msgSend: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.ptr },
  });

  const withBool = dlopen(library, {
    objc_msgSend: { args: [FFIType.ptr, FFIType.ptr, FFIType.bool], returns: FFIType.ptr },
  });

  const withPair = dlopen(library, {
    objc_msgSend: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr],
      returns: FFIType.void,
    },
  });

  const name = (text: string) => ptr(Buffer.from(`${text}\0`));
  const selector = (text: string) => objc.symbols.sel_registerName(name(text));
  const findClass = (text: string) => objc.symbols.objc_getClass(name(text));

  const string = (text: string) =>
    withObject.symbols.objc_msgSend(
      findClass('NSString'),
      selector('stringWithUTF8String:'),
      name(text),
    );

  return () => {
    const defaults = objc.symbols.objc_msgSend(
      findClass('NSUserDefaults'),
      selector('standardUserDefaults'),
    );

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
