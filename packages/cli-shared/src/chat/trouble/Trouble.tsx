import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { blockerOf, failureOf } from '@visor/shared/chats/stage-activity';
import type { ChatTrouble } from '@visor/shared/chats/stage-activity';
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

const Wrong = ({ trouble: { title, message, advice, signIn } }: { trouble: ChatTrouble }) => {
  const hex = useHex();

  return (
    <box flexDirection="column" paddingX={1} flexShrink={0}>
      <text fg={hex.error} wrapMode="word">
        {`${icons.warning}  ${message ? `${title}: ${message}` : title}`}
      </text>
      {advice && (
        <text fg={hex.muted} paddingLeft={3} wrapMode="word">
          {signIn ? 'Type /login to sign in again, then send a message.' : advice}
        </text>
      )}
    </box>
  );
};

export const Trouble = ({ snapshot, connection }: TroubleProps) => {
  const hex = useHex();
  const model = useModelTrouble(snapshot.agent.model);
  const troubles = [failureOf(snapshot.ticket), blockerOf(snapshot.ticket)];

  if (connection.status === 'reconnecting') {
    return (
      <text fg={hex.warn} paddingX={1} flexShrink={0} wrapMode="word">
        {`${icons.warning}  Lost Visor, trying again. ${connection.error ?? ''}`}
      </text>
    );
  }

  return (
    <>
      {troubles.map((trouble) => trouble && <Wrong key={trouble.title} trouble={trouble} />)}
      {model && (
        <text fg={hex.warn} paddingX={1} flexShrink={0} wrapMode="word">
          {`${icons.warning}  ${model}`}
        </text>
      )}
    </>
  );
};
