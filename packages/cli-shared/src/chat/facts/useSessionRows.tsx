import { useHex } from '@visor/cli-shared/theme/colors';
import { contextPercent } from '@visor/shared/chats/context-usage';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { modelReference } from '@visor/shared/models/model-options';
import { CacheMissesSchema } from '@visor/shared/models/session-usage';
import { formatTokens } from '@visor/shared/models/usage-labels';

import { conversationPath } from '../backend/actions';
import { useRead } from '../backend/useRead';
import { contextColor } from '../composer/conversation-parts';
import type { PanelRow } from '../details/PanelList';
import { useChat } from '../screen/store';
import { Aside, Entry, fact } from './fact-rows';

export const useSessionRows = ({ ticket, agent, usage }: ConversationSnapshot): PanelRow[] => {
  const hex = useHex();
  const open = useChat((state) => state.open);
  const { context } = agent;
  const { tokens, window } = context;
  const percent = contextPercent(context);

  const misses = useRead({
    name: 'cache-misses',
    path: `${conversationPath(ticket.key)}/cache-misses`,
    schema: CacheMissesSchema,
    wanted: usage.cacheRead > 0,
  });

  const used =
    window && percent !== null
      ? `${formatTokens(tokens ?? 0)} of ${formatTokens(window)} · ${Math.round(percent)}%`
      : formatTokens(tokens ?? 0);

  return [
    fact('Cost', usage.costLabel, { end: 'API prices' }),
    ...(usage.cacheHitPercent === undefined
      ? []
      : [fact('Cache hits', `${usage.cacheHitPercent}%`)]),
    ...(tokens === null
      ? []
      : [
          fact(
            'Context',
            <span fg={percent === null ? hex.text : contextColor(hex, percent)}>{used}</span>,
            { run: () => open('usage') },
          ),
        ]),
    fact('Input', formatTokens(usage.input)),
    fact('Output', formatTokens(usage.output)),
    ...(usage.reasoning === undefined ? [] : [fact('Thinking', formatTokens(usage.reasoning))]),
    fact('Cache read', formatTokens(usage.cacheRead)),
    fact('Cache write', formatTokens(usage.cacheWrite)),
    ...(misses
      ? [fact('Cache misses', misses.count ? `${misses.count} · ${misses.costLabel}` : '0')]
      : []),
    ...(usage.models.length > 1 ? usage.models : []).map(
      ({ provider, modelId, tokens: spent, costLabel }) => ({
        id: modelReference(provider, modelId),
        start: (
          <Entry title={modelId} end={<Aside>{`${formatTokens(spent)} · ${costLabel}`}</Aside>} />
        ),
      }),
    ),
  ];
};
