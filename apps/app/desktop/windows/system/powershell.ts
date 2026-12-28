import { system32 } from './system32';

export const POWERSHELL = system32('WindowsPowerShell', 'v1.0', 'powershell.exe');

export const QUIETLY = ['-NoProfile', '-NonInteractive', '-Command'];

export const powershellString = (value: string) => `'${value.replaceAll("'", "''")}'`;
