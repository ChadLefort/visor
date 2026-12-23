import { useHex } from '@visor/cli-shared/theme/colors';

export type SaysProps = { text: string; failed?: boolean };

export const Says = ({ text, failed = false }: SaysProps) => {
  const hex = useHex();

  return (
    <text fg={failed ? hex.error : hex.muted} wrapMode="word">
      {text}
    </text>
  );
};
