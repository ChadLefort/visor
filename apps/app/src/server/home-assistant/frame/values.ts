/** A number Home Assistant reported, as a state's string or an attribute's number. */
export const number = (value: unknown) => {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value;

  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : undefined;
};

/** A percent Home Assistant reported, like a battery's, whole and from 0 to 100. */
export const percent = (value: unknown) => {
  const found = number(value);

  return found === undefined ? undefined : Math.min(100, Math.max(0, Math.round(found)));
};
