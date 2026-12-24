import { TerminalText } from '@visor/cli-shared/code/TerminalOutput';
import type { useVimScroll } from '@visor/cli-shared/hooks/useVimScroll';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { VisibleGithubLogLine } from './log-viewer/logic';
import { buildGithubLogContentKeys } from './log-viewer/logic';

type GithubLogLinesProps = {
  lines: VisibleGithubLogLine[];
  showLineNumbers?: boolean;
};

export const GithubLogLines = ({ lines, showLineNumbers = false }: GithubLogLinesProps) => {
  const hex = useHex();

  const lineNumbers = new Map(lines.map((line, index) => [index, line.lineNumber]));
  const keyedLines = buildGithubLogContentKeys(lines);

  return (
    <line-number
      showLineNumbers={showLineNumbers}
      lineNumbers={lineNumbers}
      fg={hex.muted}
      minWidth={4}
      paddingRight={1}
      width="100%"
    >
      <text width="100%">
        {keyedLines.map(({ line, key }, index) => (
          <span key={key} fg={hex[line.color]}>
            {index > 0 && <br />}
            <TerminalText text={line.content} color={hex[line.color]} bold={line.bold} />
          </span>
        ))}
      </text>
    </line-number>
  );
};

export const GithubLogContent = ({
  lines,
  showLineNumbers,
  scrollboxRef,
  viewportHeight,
}: {
  lines: VisibleGithubLogLine[];
  showLineNumbers: boolean;
  scrollboxRef: ReturnType<typeof useVimScroll>['scrollboxRef'];
  viewportHeight: number;
}) => (
  <box height={viewportHeight} flexShrink={0}>
    <scrollbox ref={scrollboxRef} height="100%" scrollY={true}>
      <GithubLogLines lines={lines} showLineNumbers={showLineNumbers} />
    </scrollbox>
  </box>
);
