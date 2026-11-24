export const VISOR_PROFILE = '.config/visor';

export const PI_FOLDER = '.pi';

export const PI_AGENT = `${PI_FOLDER}/agent`;

export const BACKUPS_FOLDER = '.visor-backups';

export const REPLACED = 'replaced-';

export const FRESH_FOLDER = '.visor-fresh-user';

export const STASH = 'stash-';

export const TRIAL = 'trial-';

/** `YYYYMMDD-HHMMSS` in local time, which names backups and what's set aside. */
export const STAMP_PATTERN = '\\d{8}-\\d{6}';

const two = (value: number) => String(value).padStart(2, '0');

export const stamp = (date: Date) =>
  `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;

const STAMP_PARTS = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/;

/** The local time a name starting with a stamp was made, or undefined when it doesn't start with one. */
export const stampedAt = (name: string) => {
  const parts = STAMP_PARTS.exec(name)?.slice(1).map(Number);

  if (!parts) return undefined;

  const [year = 0, month = 1, day = 1, hours = 0, minutes = 0, seconds = 0] = parts;

  return new Date(year, month - 1, day, hours, minutes, seconds);
};
