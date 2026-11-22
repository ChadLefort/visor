// Binary units named GB and MB, as Beszel and macOS name them.
export const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

export const unitFor = (bytes: number) => {
  let unit = 0;

  while (unit < BYTE_UNITS.length - 1 && bytes / 1024 ** unit >= 1000) unit++;

  return unit;
};

export const amount = (value: number) =>
  value < 100 ? String(Math.round(value * 10) / 10) : String(Math.round(value));

/** Bytes, like `640 MB` or `1.9 TB`. */
export const formatBytes = (bytes: number) => {
  const unit = unitFor(bytes);

  return `${amount(bytes / 1024 ** unit)} ${BYTE_UNITS[unit]}`;
};
