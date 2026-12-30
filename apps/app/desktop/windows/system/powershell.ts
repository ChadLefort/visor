import { system32 } from './system32';

export const POWERSHELL = system32('WindowsPowerShell', 'v1.0', 'powershell.exe');

export const QUIETLY = ['-NoProfile', '-NonInteractive', '-Command'];

// oxlint-disable-next-line visor/comments -- PowerShell also ends a string at a typographic quote, like the one in a folder named Zoë’s PC
export const powershellString = (value: string) => `'${value.replaceAll(/['‘’‚‛]/g, '$&$&')}'`;
