// Binary units named GB and MB, as Beszel and macOS name them.
export const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

// The largest unit that keeps the number under 1000, so 1000 bytes read as 1 KB.
export const unitFor = (bytes: number) => {
  let unit = 0;

  while (unit < BYTE_UNITS.length - 1 && bytes / 1024 ** unit >= 1000) unit++;

  return unit;
};

// One decimal below 100, so 11.5 GB and 9.6 GB read, and none above, so 205 GB doesn't say 205.0.
export const amount = (value: number) =>
  value < 100 ? String(Math.round(value * 10) / 10) : String(Math.round(value));

/** Bytes, like `640 MB` or `1.9 TB`. */
export const formatBytes = (bytes: number) => {
  const unit = unitFor(bytes);

  return `${amount(bytes / 1024 ** unit)} ${BYTE_UNITS[unit]}`;
};
