export const number = (value: unknown) => {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value;

  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : undefined;
};

export const percent = (value: unknown) => {
  const found = number(value);

  return found === undefined ? undefined : Math.min(100, Math.max(0, Math.round(found)));
};
