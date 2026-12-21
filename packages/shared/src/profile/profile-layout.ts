export const VISOR_PROFILE = '.config/visor';

export const BACKEND_LOG = 'backend.log';

export const PI_DIRECTORY = '.pi';

export const PI_AGENT = `${PI_DIRECTORY}/agent`;

export const BACKUPS_DIRECTORY = '.visor-backups';

export const REPLACED = 'replaced-';

export const FRESH_DIRECTORY = '.visor-fresh-user';

export const STASH = 'stash-';

export const TRIAL = 'trial-';

export const STAMP_PATTERN = String.raw`\d{8}-\d{6}`;

const two = (value: number) => String(value).padStart(2, '0');

export const stamp = (date: Date) =>
  `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;

const STAMP_PARTS = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/;

export const stampedAt = (name: string) => {
  const parts = STAMP_PARTS.exec(name)?.slice(1).map(Number);

  if (!parts) return undefined;

  const [year = 0, month = 1, day = 1, hours = 0, minutes = 0, seconds = 0] = parts;

  return new Date(year, month - 1, day, hours, minutes, seconds);
};
