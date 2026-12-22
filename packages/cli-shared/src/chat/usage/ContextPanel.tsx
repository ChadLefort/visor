import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { Popup } from '@visor/cli-shared/popup/Popup';
import { currentTheme, useThemeStore } from '@visor/cli-shared/theme/appearance';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { apiPath } from '@visor/shared/api/api-paths';
import { BURDEN_TONES, ContextBurdenSchema } from '@visor/shared/chats/context-burden';
import type { BurdenPart } from '@visor/shared/chats/context-burden';
import { contextPercent } from '@visor/shared/chats/context-usage';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { formatTokens } from '@visor/shared/models/usage-labels';

import { answerQuery } from '../backend/useRead';
import { contextColor } from '../status-line/conversation-parts';
import { BAR_AT, USAGE_WIDTH, UsageMeter } from './UsageMeter';
import { useClosingKeys } from './useClosingKeys';

type PartProps = { part: BurdenPart; total: number };

const Part = ({ part, total }: PartProps) => {
  const hex = useHex();
  const { palette } = currentTheme(useThemeStore((state) => state.appearance));
  const tone = BURDEN_TONES[part.label];

  return (
    <text wrapMode="none">
      <span fg={tone ? palette[tone] : hex.muted}>{icons.circleFilled}</span>
      <span fg={hex.secondary}>{` ${part.label.padEnd(BAR_AT - 2)}`}</span>
      <span fg={hex.muted}>
        {`${formatTokens(part.tokens)} · ${Math.round((part.tokens / total) * 100)}%`}
      </span>
    </text>
  );
};

export const ContextPanel = ({ snapshot }: { snapshot: ConversationSnapshot }) => {
  const { ticket, agent } = snapshot;
  const { context } = agent;
  const hex = useHex();
  const { chats } = useApp();
  const percent = contextPercent(context);

  const { data } = useQuery({
    ...answerQuery(chats, {
      path: apiPath('contextBurden', { key: ticket.key }),
      schema: ContextBurdenSchema,
    }),
    staleTime: 10_000,
  });

  const size = context.window ? ` of ${formatTokens(context.window)}` : '';

  useClosingKeys();

  return (
    <Popup title="Context" about={agent.model.name} width={USAGE_WIDTH}>
      <box flexDirection="column" gap={1} paddingTop={1} flexShrink={0}>
        {percent === null || context.tokens === null ? (
          <text fg={hex.muted}>{context.reason ?? 'Not known yet.'}</text>
        ) : (
          <UsageMeter
            name="Used"
            percent={percent}
            color={contextColor(hex, percent)}
            note={`${formatTokens(context.tokens)}${size} tokens`}
          />
        )}
        {data && data.tokens > 0 ? (
          <box flexDirection="column">
            {data.parts.map((part) => (
              <Part key={part.label} part={part} total={data.tokens} />
            ))}
          </box>
        ) : null}
      </box>
    </Popup>
  );
};
