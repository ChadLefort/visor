import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { ARTIFACT_KIND_LABELS, artifactPath } from '@visor/shared/chats/artifacts';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import type { PanelRow } from '../details/PanelList';
import { useBrowse } from '../links/useBrowse';
import { Entry } from './fact-rows';

export const useArtifactRows = ({
  ticket,
  artifacts = [],
  claudeArtifacts = [],
}: ConversationSnapshot): PanelRow[] => {
  const hex = useHex();
  const browse = useBrowse();

  const row = (id: string, title: string, about: string, target: string): PanelRow => ({
    id,
    start: <Entry mark={<span fg={hex.purple}>{icons.log}</span>} title={title} notes={[about]} />,
    run: () => browse(target),
  });

  return [
    ...artifacts.map(({ id, title, kind, versions: [version = 1] }) =>
      row(
        `artifact-${id}`,
        title,
        `${ARTIFACT_KIND_LABELS[kind]}${version > 1 ? ` · version ${version}` : ''}`,
        artifactPath(ticket.key, id),
      ),
    ),
    ...claudeArtifacts.map(({ id, title, url }) => row(`claude-${id}`, title, 'claude.ai', url)),
  ];
};
