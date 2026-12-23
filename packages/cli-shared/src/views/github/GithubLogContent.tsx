import type { useVimScroll } from '@visor/cli-shared/hooks/useVimScroll';
import { useHex } from '@visor/cli-shared/theme/colors';

import type { VisibleGithubLogLine } from './log-viewer/logic';
import { buildGithubLogContentKeys } from './log-viewer/logic';

const renderSegments = (line: VisibleGithubLogLine) => {
  let offset = 0;

  return line.segments.map((segment) => {
    const key = `${line.text.slice(0, 20)}-${offset}-${segment.fg ?? 'default'}-${segment.bold ? 'b' : 'n'}`;

    offset += segment.text.length;

    return (
      <span key={key} fg={segment.fg}>
        {segment.bold ? <strong>{segment.text}</strong> : segment.text}
      </span>
    );
  });
};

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
            {renderSegments(line)}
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
