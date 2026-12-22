import type { ScrollBoxRenderable } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { useBrowse } from '@visor/cli-shared/chat/backend/useBrowse';
import { Hints } from '@visor/cli-shared/components/Hints';
import type { GitHubRelease } from '@visor/cli-shared/features/packages/api';
import type { PackageDetail } from '@visor/cli-shared/features/packages/packages';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { hintsOf, pressMove } from '@visor/cli-shared/navigation/moves';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { scrollKeys } from '@visor/cli-shared/navigation/scroll-keys';
import { usePopupKeys } from '@visor/cli-shared/popup/host';
import { Popup } from '@visor/cli-shared/popup/Popup';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useMarkdownSyntaxStyle } from '@visor/cli-shared/theme/markdown';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import { useRef } from 'react';

const WIDTH = 100;
const CHROME = 12;
const LEAVES = new Set(['escape', 'q', 'h', 'left']);

const notesOf = (releases: readonly GitHubRelease[]) =>
  releases
    .map(({ name, publishedAt, body }) => {
      const date = new Date(publishedAt).toLocaleDateString();

      return `## ${name}  (${date})\n\n${body.trim() || '*(no release notes)*'}`;
    })
    .join('\n\n---\n\n') || 'No GitHub releases found.';

type ReleaseNotesProps = { name: string; detail: PackageDetail; onBack: () => void };

export const ReleaseNotes = ({ name, detail, onBack }: ReleaseNotesProps) => {
  const hex = useHex();
  const browse = useBrowse();
  const syntaxStyle = useMarkdownSyntaxStyle();
  const window = useTerminalDimensions();
  const box = useRef<ScrollBoxRenderable>(null);
  const { npmUrl, repositoryUrl } = detail.metadata;

  const moves: PaneMove[] = [
    { key: 'j/k', label: 'Scroll' },
    { key: 'enter', label: 'Pick a version', run: onBack },
    { key: 'o', label: 'npmx', run: () => browse(npmUrl) },
    ...(repositoryUrl ? [{ key: 'O', label: 'GitHub', run: () => browse(repositoryUrl) }] : []),
  ];

  usePopupKeys((event) => {
    const key = keyName(event);

    if (LEAVES.has(key)) onBack();
    else if (!pressMove(moves, key)) scrollKeys(box)[key]?.();

    return true;
  });

  return (
    <Popup title={`What changed in ${name}`} width={WIDTH} onLeave={onBack}>
      <scrollbox
        ref={box}
        marginTop={1}
        height={Math.max(1, window.height - CHROME)}
        focusable={false}
        verticalScrollbarOptions={scrollbar(hex)}
      >
        <markdown content={notesOf(detail.releases)} syntaxStyle={syntaxStyle} conceal />
      </scrollbox>
      <Hints hints={hintsOf(moves)} width={Math.min(WIDTH, window.width) - 8} />
    </Popup>
  );
};
