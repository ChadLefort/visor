const named = (names: readonly string[]) => names.map((name) => `\`${name}\``).join(', ');

export const refuseOtherActions = <T extends object>(
  args: T,
  action: string,
  others: readonly (keyof T & string)[],
) => {
  const extra = others.filter((name) => args[name] !== undefined);

  if (extra.length) throw new Error(`Leave out ${named(extra)} for a ${action}.`);
};
