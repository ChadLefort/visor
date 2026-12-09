import { dlopen, FFIType, ptr } from 'bun:ffi';
import type { Pointer } from 'bun:ffi';

// An experiment: hides macOS's button beside selected text (WebKit's "Siri affordance", the
// Writing Tools button) in Visor's web views. AppKit asks the focused view whether to show it
// through -[WKWebView allowsWritingToolsAffordance], so this makes WebKit's answer NO, borrowing
// -[NSObject isProxy] as a method that always returns NO. That method is undocumented WebKit, used
// because of WebKit bug 327446: on shipped macOS 27, WKWebViewConfiguration's writingToolsBehavior
// set to none doesn't hide the button. Delete this module once Electrobun exposes writingToolsBehavior
// and macOS ships that fix. Anything missing leaves WebKit as it is.

type Handle = Pointer | bigint;

export type ObjcRuntime = {
  findClass: (name: string) => Handle | null;
  findMethod: (owner: Handle, selector: string) => Handle | null;
  replace: (owner: Handle, selector: string, method: Handle, donor: Handle) => void;
};

const loadRuntime = (): ObjcRuntime => {
  const objc = dlopen('/usr/lib/libobjc.A.dylib', {
    objc_getClass: { args: [FFIType.ptr], returns: FFIType.ptr },
    sel_registerName: { args: [FFIType.ptr], returns: FFIType.ptr },
    class_getInstanceMethod: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr },
    method_getImplementation: { args: [FFIType.ptr], returns: FFIType.ptr },
    method_getTypeEncoding: { args: [FFIType.ptr], returns: FFIType.ptr },
    class_replaceMethod: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr],
      returns: FFIType.ptr,
    },
  });

  const { symbols } = objc;
  const name = (text: string) => ptr(Buffer.from(`${text}\0`));
  const selector = (text: string) => symbols.sel_registerName(name(text));

  return {
    findClass: (className) => symbols.objc_getClass(name(className)),
    findMethod: (owner, method) => symbols.class_getInstanceMethod(owner, selector(method)),
    // Only on the class itself, so a superclass's method is never touched.
    replace: (owner, method, original, donor) => {
      symbols.class_replaceMethod(
        owner,
        selector(method),
        symbols.method_getImplementation(donor),
        symbols.method_getTypeEncoding(original),
      );
    },
  };
};

// oxlint-disable-next-line visor/comments -- WebKit applies the change once per process
/** Hides the button the first time it's called; later windows find WebKit already changed. */
export const writingToolsAffordanceHider = (
  runtime: () => ObjcRuntime = loadRuntime,
  platform: NodeJS.Platform = process.platform,
) => {
  let attempted = false;

  return () => {
    if (attempted || platform !== 'darwin') return false;

    attempted = true;

    try {
      const objc = runtime();
      const webView = objc.findClass('WKWebView');
      const object = objc.findClass('NSObject');
      const original = webView && objc.findMethod(webView, 'allowsWritingToolsAffordance');
      const donor = object && objc.findMethod(object, 'isProxy');

      if (!webView || !original || !donor) return false;

      objc.replace(webView, 'allowsWritingToolsAffordance', original, donor);

      return true;
    } catch {
      return false;
    }
  };
};
