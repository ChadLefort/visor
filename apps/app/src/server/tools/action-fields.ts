export const refuseExtraFields = (
  action: string,
  args: object,
  fields: Record<string, ReadonlySet<string>>,
) => {
  const extra = Object.keys(args).filter(
    (field) => field !== 'action' && !fields[action]?.has(field),
  );

  if (extra.length) {
    throw new Error(`${action} doesn't take ${extra.map((field) => `\`${field}\``).join(', ')}.`);
  }
};

export const requireField = <T>(value: T | undefined, action: string, field: string) => {
  if (value === undefined) throw new Error(`${action} needs \`${field}\`.`);

  return value;
};
