import { dlopen, FFIType, ptr } from 'bun:ffi';

export const OBJC_LIBRARY = '/usr/lib/libobjc.A.dylib';

export const loadObjc = () => {
  const objc = dlopen(OBJC_LIBRARY, {
    objc_getClass: { args: [FFIType.ptr], returns: FFIType.ptr },
    sel_registerName: { args: [FFIType.ptr], returns: FFIType.ptr },
    objc_msgSend: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.ptr },
  });

  const name = (text: string) => ptr(Buffer.from(`${text}\0`));

  return {
    name,
    selector: (text: string) => objc.symbols.sel_registerName(name(text)),
    findClass: (text: string) => objc.symbols.objc_getClass(name(text)),
    send: objc.symbols.objc_msgSend,
  };
};
