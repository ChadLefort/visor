import { usePane } from '@visor/cli-shared/app/pane';
import { useHex } from '@visor/cli-shared/theme/colors';

/** A faint line between a view's sections, like the one under the title, as wide as the pane allows. */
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
