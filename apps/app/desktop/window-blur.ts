import { dlopen, FFIType, type Pointer, ptr } from 'bun:ffi';

// Ghostty's background-blur-radius: the window server blurs whatever is behind a see-through
// window. CGSSetWindowBackgroundBlurRadius is private macOS API, so it's looked up by name and any
// failure just leaves the window unblurred.
const load = () => {
  const graphics = dlopen('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics', {
    CGSMainConnectionID: { args: [], returns: FFIType.i32 },
    CGSSetWindowBackgroundBlurRadius: {
      args: [FFIType.i32, FFIType.u32, FFIType.i32],
      returns: FFIType.i32,
    },
  });

  const objc = dlopen('/usr/lib/libobjc.A.dylib', {
    sel_registerName: { args: [FFIType.ptr], returns: FFIType.ptr },
    objc_msgSend: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i64 },
  });

  const windowNumber = objc.symbols.sel_registerName(ptr(Buffer.from('windowNumber\0')));

  return (window: Pointer, radius: number) => {
    const number = Number(objc.symbols.objc_msgSend(window, windowNumber));
    const connection = graphics.symbols.CGSMainConnectionID();

    return graphics.symbols.CGSSetWindowBackgroundBlurRadius(connection, number, radius) === 0;
  };
};

let blur: ReturnType<typeof load> | undefined;
let unavailable = false;

/** Blurs the desktop behind the window by `radius` points; 0 turns it off. */
export const setWindowBlur = (window: Pointer | null, radius: number) => {
  if (!window || unavailable || process.platform !== 'darwin') return false;

  try {
    blur ??= load();

    return blur(window, radius);
  } catch (error) {
    unavailable = true;
    console.error(
      `Visor window blur is off. ${error instanceof Error ? error.message : 'macOS refused it.'}`,
    );

    return false;
  }
};
