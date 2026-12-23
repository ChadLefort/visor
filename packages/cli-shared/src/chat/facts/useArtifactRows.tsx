import { useBrowse } from '@visor/cli-shared/navigation/useBrowse';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { artifactNote, artifactPath, CLAUDE_ARTIFACT_HOST } from '@visor/shared/chats/artifacts';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import type { PanelRow } from '../window/PanelList';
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
      row(`artifact-${id}`, title, artifactNote(kind, version), artifactPath(ticket.key, id)),
    ),
    ...claudeArtifacts.map(({ id, title, url }) =>
      row(`claude-${id}`, title, CLAUDE_ARTIFACT_HOST, url),
    ),
  ];
};
