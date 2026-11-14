import { execFile } from 'node:child_process';

import { TextAttributes } from '@opentui/core';
import { KeyHint } from '@visor/cli-shared/components/KeyHint';
import { useToast } from '@visor/cli-shared/components/Toast';
import type { GitHubRelease, PackageMetadata } from '@visor/cli-shared/features/packages/api';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { useVimScroll } from '@visor/cli-shared/hooks/useVimScroll';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useMarkdownSyntaxStyle } from '@visor/cli-shared/theme/markdown';
import { useMemo } from 'react';

import { buildReleaseMarkdown, getReleaseViewerKeyAction } from './release-logic';

type ReleaseViewerProps = {
  packageName: string;
  currentVersion: string;
  metadata: PackageMetadata;
  releases: GitHubRelease[];
  onContinue: () => void;
  onBack: () => void;
};

const releaseViewerHints = [
  { key: 'j/k', label: 'Scroll' },
  { key: 'J/K', label: 'Fast' },
  { key: 'd/u', label: 'Half page' },
  { key: 'g/G', label: 'Top/Bottom' },
  { key: 'o', label: 'Open npmx' },
  { key: 'enter', label: 'Continue' },
  { key: 'h', label: 'Back' },
];

const openPackageInBrowser = (npmUrl: string, toast: ReturnType<typeof useToast>['toast']) => {
  execFile('open', [npmUrl]);
  toast('Opened in browser', 'info');
};

const useReleaseViewerKeyboard = ({
  npmUrl,
  onContinue,
  onBack,
}: {
  npmUrl: string;
  onContinue: () => void;
  onBack: () => void;
}) => {
  const { toast } = useToast();

  // Key dispatch is already backed by tested action mapping
  // fallow-ignore-next-line complexity
  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    const action = getReleaseViewerKeyAction(event.name);

    if (action === 'continue') return onContinue();

    if (action === 'open') return openPackageInBrowser(npmUrl, toast);

    if (action === 'back') onBack();
  });
};

const ReleaseViewerMeta = ({
  packageName,
  currentVersion,
  metadata,
}: {
  packageName: string;
  currentVersion: string;
  metadata: PackageMetadata;
}) => {
  const hex = useHex();

  return (
    <>
      <text fg={hex.primary} attributes={TextAttributes.BOLD}>
        {packageName}@{currentVersion}
      </text>
      <text fg={hex.secondary}>
        {icons.package} npmx: {metadata.npmUrl}
      </text>
      {metadata.repositoryUrl ? (
        <text fg={hex.secondary}>
          {icons.github} GitHub: {metadata.repositoryUrl}
        </text>
      ) : null}
      <text fg={hex.primary} attributes={TextAttributes.BOLD}>
        Recent releases:
      </text>
    </>
  );
};

export const ReleaseViewer = ({
  packageName,
  currentVersion,
  metadata,
  releases,
  onContinue,
  onBack,
}: ReleaseViewerProps) => {
  const hex = useHex();

  const { scrollboxRef } = useVimScroll();
  const markdownContent = useMemo(() => buildReleaseMarkdown(releases), [releases]);
  const syntaxStyle = useMarkdownSyntaxStyle();

  useReleaseViewerKeyboard({ npmUrl: metadata.npmUrl, onContinue, onBack });

  return (
    <box flexDirection="column" gap={2} flexGrow={1}>
      <ReleaseViewerMeta
        packageName={packageName}
        currentVersion={currentVersion}
        metadata={metadata}
      />
      <scrollbox
        ref={scrollboxRef}
        flexGrow={1}
        flexShrink={1}
        scrollY={true}
        scrollbarOptions={{
          trackOptions: {
            backgroundColor: hex.muted,
            foregroundColor: hex.secondary,
          },
        }}
      >
        <markdown content={markdownContent} syntaxStyle={syntaxStyle} conceal={true} />
      </scrollbox>
      <KeyHint hints={releaseViewerHints} />
    </box>
  );
};
