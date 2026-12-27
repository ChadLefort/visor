import type { FC } from 'react';

export const InlineCode: FC<{ text: string }> = ({ text }) =>
  text
    .split('`')
    .map((part, index) => (index % 2 ? <code key={`${index}:${part}`}>{part}</code> : part));
