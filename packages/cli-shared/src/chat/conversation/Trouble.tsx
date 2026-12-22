import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { markFor } from '@visor/shared/models/model-availability';

import { useDashboardPart } from '../backend/live';
import type { Connection } from '../backend/live';

export type TroubleProps = { snapshot: ConversationSnapshot; connection: Connection };

const useModelTrouble = ({ provider, id, name }: ConversationSnapshot['agent']['model']) => {
  const mark = useDashboardPart(({ modelAvailability }) =>
    markFor(modelAvailability?.marks, { provider, modelId: id }),
  );

  if (!mark) return undefined;

  const ways =
    mark.kind === 'refused'
      ? 'Pick another one, or pick it again to retry it.'
      : 'Pick another one.';

  return `${name} is unavailable: ${mark.reason}. ${ways}`;
};

export const Trouble = ({ snapshot, connection }: TroubleProps) => {
  const hex = useHex();
  const model = useModelTrouble(snapshot.agent.model);
  const { failure, blocker, status } = snapshot.ticket;
  const wrong = failure?.message ?? (status === 'blocked' ? (blocker ?? 'Blocked') : undefined);

  if (connection.status === 'reconnecting') {
    return (
      <text fg={hex.warn} paddingX={1} flexShrink={0} wrapMode="word">
        {`${icons.warning}  Lost Visor, trying again. ${connection.error ?? ''}`}
      </text>
    );
  }

  return (
    <>
      {wrong && (
        <text fg={hex.error} paddingX={1} flexShrink={0} wrapMode="word">
          {`${icons.warning}  ${wrong}`}
        </text>
      )}
      {model && (
        <text fg={hex.warn} paddingX={1} flexShrink={0} wrapMode="word">
          {`${icons.warning}  ${model}`}
        </text>
      )}
    </>
  );
};
