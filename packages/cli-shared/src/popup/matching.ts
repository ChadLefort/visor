type Searchable = { label: string; detail?: string; group?: string; also?: string };

export const matching = <T extends Searchable>(items: readonly T[], query: string) => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);

  return items.filter(({ label, detail = '', group = '', also = '' }) => {
    const text = `${label} ${detail} ${group} ${also}`.toLowerCase();

    return words.every((word) => text.includes(word));
  });
};
