import type { ScrollBoxRenderable } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { Hints } from '@visor/cli-shared/components/Hints';
import type { GitHubRelease } from '@visor/cli-shared/features/packages/api';
import { PACKAGES_KEY } from '@visor/cli-shared/features/packages/packages';
import type { PackageDetail, PackageStatus } from '@visor/cli-shared/features/packages/packages';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { isBackKey } from '@visor/cli-shared/navigation/keyboard';
import { hintsOf, pressMove, SCROLLS } from '@visor/cli-shared/navigation/moves';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { scrollKeys } from '@visor/cli-shared/navigation/scroll-keys';
import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { Says } from '@visor/cli-shared/page/Says';
import { usePopupKeys } from '@visor/cli-shared/popup/host';
import { showPopup } from '@visor/cli-shared/popup/page-popups';
import { Popup } from '@visor/cli-shared/popup/Popup';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useMarkdownSyntaxStyle } from '@visor/cli-shared/theme/markdown';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import { useRef } from 'react';

import { VersionList } from './VersionList';

const WIDTH = 100;
const CHROME = 12;

const notesOf = (releases: readonly GitHubRelease[]) =>
  releases
    .map(({ name, publishedAt, body }) => {
      const date = new Date(publishedAt).toLocaleDateString();

      return `## ${name}  (${date})\n\n${body.trim() || '*(no release notes)*'}`;
    })
    .join('\n\n---\n\n') || 'No GitHub releases found.';

const useDetail = (pkg: PackageStatus) => {
  const { tools } = useApp();

  return useQuery({
    queryKey: [...PACKAGES_KEY, pkg.name, pkg.current],
    queryFn: () => tools.packageDetail(pkg),
  });
};

type ReleaseNotesProps = { pkg: PackageStatus; onLeave: () => void };

const useNotesMoves = ({ pkg, onLeave }: ReleaseNotesProps, detail?: PackageDetail): PaneMove[] => {
  const browse = useBrowse();

  if (!detail) return [];

  const { versions, metadata } = detail;
  const { npmUrl, repositoryUrl } = metadata;
  const back = () => showPopup(<ReleaseNotes pkg={pkg} onLeave={onLeave} />);
  const pick = () => showPopup(<VersionList pkg={pkg} versions={versions} onLeave={back} />);

  return [
    SCROLLS,
    ...(versions.length ? [{ key: 'enter', label: 'Pick a version', run: pick }] : []),
    { key: 'o', label: 'npmx', run: () => browse(npmUrl) },
    ...(repositoryUrl ? [{ key: 'O', label: 'GitHub', run: () => browse(repositoryUrl) }] : []),
  ];
};

const standing = ({ current }: PackageStatus, versions: readonly string[] | undefined) =>
  versions && !versions.length ? `${current} is the newest version` : `You have ${current}`;

export const ReleaseNotes = (props: ReleaseNotesProps) => {
  const { pkg, onLeave } = props;
  const hex = useHex();
  const syntaxStyle = useMarkdownSyntaxStyle();
  const window = useTerminalDimensions();
  const box = useRef<ScrollBoxRenderable>(null);
  const { data, error } = useDetail(pkg);
  const moves = useNotesMoves(props, data);

  usePopupKeys((event) => {
    const key = keyName(event);

    if (isBackKey(key)) onLeave();
    else if (!pressMove(moves, key)) scrollKeys(box)[key]?.();

    return true;
  });

  return (
    <Popup
      title={`What changed in ${pkg.name}`}
      about={standing(pkg, data?.versions)}
      width={WIDTH}
      onLeave={onLeave}
    >
      <scrollbox
        ref={box}
        marginTop={1}
        height={Math.max(1, window.height - CHROME)}
        focusable={false}
        verticalScrollbarOptions={scrollbar(hex)}
      >
        {data ? (
          <markdown content={notesOf(data.releases)} syntaxStyle={syntaxStyle} conceal />
        ) : (
          <Says text={error?.message ?? 'Reading what changed...'} failed={error !== null} />
        )}
      </scrollbox>
      <Hints hints={hintsOf(moves)} width={Math.min(WIDTH, window.width) - 8} />
    </Popup>
  );
};
