import { useHex } from '@visor/cli-shared/theme/colors';
import { useMarkdownSyntaxStyle } from '@visor/cli-shared/theme/markdown';

type ProseProps = {
  text: string;
  streaming?: boolean;
  quiet?: boolean;
};

export const Prose = ({ text, streaming = false, quiet = false }: ProseProps) => {
  const hex = useHex();
  const syntaxStyle = useMarkdownSyntaxStyle();

  return (
    <markdown
      content={text}
      syntaxStyle={syntaxStyle}
      fg={quiet ? hex.secondary : hex.text}
      conceal
      streaming={streaming}
      width="100%"
    />
  );
};
