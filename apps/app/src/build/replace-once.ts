export const replaceOnce = (
  source: string,
  find: string | RegExp,
  replacement: string,
  changed: string,
) => {
  if (source.split(find).length !== 2) throw new Error(changed);

  return source.replace(find, () => replacement);
};
