import files from './release-files.json';

export const releaseFiles = (version: string) =>
  files.map((pattern) => pattern.replace('<version>', version));
