import { useHex } from '@visor/cli-shared/theme/colors';

export const Badge = ({ children }: { children: string }) => {
  const hex = useHex();

  return <span fg={hex.secondary} bg={hex.focusBg}>{` ${children} `}</span>;
};
