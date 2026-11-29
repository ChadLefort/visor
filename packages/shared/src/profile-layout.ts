export const VISOR_PROFILE = '.config/visor';

export const PI_FOLDER = '.pi';

export const PI_AGENT = `${PI_FOLDER}/agent`;

export const BACKUPS_FOLDER = '.visor-backups';

export const REPLACED = 'replaced-';

export const FRESH_FOLDER = '.visor-fresh-user';

export const STASH = 'stash-';

export const TRIAL = 'trial-';

export const STAMP_PATTERN = String.raw`\d{8}-\d{6}`;

const two = (value: number) => String(value).padStart(2, '0');

export const stamp = (date: Date) =>
  `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
