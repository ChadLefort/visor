export type HintLabel = string | { value: string }[];

const MAX_LABEL = 60;

export const hintLabel = ({ label }: { label: HintLabel }) => {
  const text = typeof label === 'string' ? label : label.map(({ value }) => value).join('');

  return text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text;
};
