import { win32 } from 'node:path';

export const system32 = (...path: string[]) =>
  win32.join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'System32', ...path);
