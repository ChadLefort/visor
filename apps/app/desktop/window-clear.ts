import { dlopen, FFIType, type Pointer, ptr } from 'bun:ffi';

// What Electrobun's `transparent` window option does, done here instead: that option also turns
// every CEF browser pane in the window into an off-screen view, which never learns its new size
// and stretches its first frame to fit. AppKit wants these on the main thread, so each setter runs
// there through performSelectorOnMainThread.
const load = () => {
  const library = '/usr/lib/libobjc.A.dylib';

  const objc = dlopen(library, {
    objc_getClass: { args: [FFIType.ptr], returns: FFIType.ptr },
    sel_registerName: { args: [FFIType.ptr], returns: FFIType.ptr },
    objc_msgSend: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr },
  });

  const perform = dlopen(library, {
    objc_msgSend: {
      args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.bool],
      returns: FFIType.void,
    },
  });

  const name = (text: string) => ptr(Buffer.from(`${text}\0`));
  const selector = (text: string) => objc.symbols.sel_registerName(name(text));
  const onMain = selector('performSelectorOnMainThread:withObject:waitUntilDone:');

  const clear = objc.symbols.objc_msgSend(
    objc.symbols.objc_getClass(name('NSColor')),
    selector('clearColor'),
  );

  return (window: Pointer) => {
    perform.symbols.objc_msgSend(window, onMain, selector('setBackgroundColor:'), clear, false);
    // A nil object reads as NO for these BOOL setters.
    perform.symbols.objc_msgSend(window, onMain, selector('setOpaque:'), null, false);
    perform.symbols.objc_msgSend(window, onMain, selector('setHasShadow:'), null, false);
  };
};

/** Lets the window show what's behind it wherever the page draws see-through. */
export const clearWindowBackground = (window: Pointer | null) => {
  if (!window || process.platform !== 'darwin') return;

  try {
    load()(window);
  } catch (error) {
    console.error(
      `Visor window stays opaque. ${error instanceof Error ? error.message : 'macOS refused it.'}`,
    );
  }
};
