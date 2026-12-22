import { useHex } from '@visor/cli-shared/theme/colors';

import { useCodeColors } from '../code/useCodeColors';

type ProseProps = {
  text: string;
  streaming?: boolean;
  quiet?: boolean;
};

export const Prose = ({ text, streaming = false, quiet = false }: ProseProps) => {
  const hex = useHex();
  const colors = useCodeColors('language');

  return (
    <markdown
      content={text}
      {...colors}
      fg={quiet ? hex.secondary : hex.text}
      conceal
      streaming={streaming}
      width="100%"
    />
  );
};
