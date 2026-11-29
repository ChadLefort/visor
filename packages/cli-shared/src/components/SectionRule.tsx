import { usePane } from '@visor/cli-shared/app/pane';
import { useHex } from '@visor/cli-shared/theme/colors';

export const SectionRule = () => {
  const hex = useHex();

  const { width } = usePane();

  return (
    <box flexShrink={0} height={1} overflow="hidden">
      <text fg={hex.border} wrapMode="none">
        {'─'.repeat(width)}
      </text>
    </box>
  );
};
