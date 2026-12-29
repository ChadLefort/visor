export const needed = (value: string | undefined, name: string) => {
  if (!value) throw new Error(`Pass \`${name}\` too.`);

  return value;
};
