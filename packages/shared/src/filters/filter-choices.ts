type Choice = { id: string; count: number };

export const usefulChoices = <T extends Choice>(
  choices: readonly T[],
  total: number,
  chosen: readonly string[],
) => choices.filter(({ id, count }) => chosen.includes(id) || (count > 0 && count < total));

export const showsFilters = (useful: readonly Choice[], chosen: readonly string[]) =>
  useful.length > 1 || chosen.length > 0;
