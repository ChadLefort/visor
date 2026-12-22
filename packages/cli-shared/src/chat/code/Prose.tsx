import { useHex } from '@visor/cli-shared/theme/colors';

import { useLinkPress } from '../backend/useOpenLink';
import { useCodeColors } from './useCodeColors';

type ProseProps = {
  text: string;
  streaming?: boolean;
  quiet?: boolean;
};

export const Prose = ({ text, streaming = false, quiet = false }: ProseProps) => {
  const hex = useHex();
  const colors = useCodeColors('language');
  const openLink = useLinkPress();

  return (
    <markdown
      content={text}
      {...colors}
      fg={quiet ? hex.secondary : hex.text}
      conceal
      streaming={streaming}
      width="100%"
      onMouseUp={openLink}
    />
  );
};
