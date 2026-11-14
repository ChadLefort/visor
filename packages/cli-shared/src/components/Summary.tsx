import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';

type SummaryProps = {
  items: Array<{ label: string; value: string }>;
  title?: string;
};

export const Summary = ({ items, title = 'Summary' }: SummaryProps) => {
  const hex = useHex();

  return (
    <box flexDirection="column" gap={0}>
      <text fg={hex.primary} attributes={TextAttributes.BOLD}>
        {title}:
      </text>
      {items.map((item) => (
        <text key={item.label}>
          <span fg={hex.secondary}>{item.label}: </span>
          <span fg={hex.text}>{item.value}</span>
        </text>
      ))}
    </box>
  );
};
