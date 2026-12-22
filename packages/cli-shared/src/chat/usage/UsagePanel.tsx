import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { currentTheme, useThemeStore } from '@visor/cli-shared/theme/appearance';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { BURDEN_TONES, ContextBurdenSchema } from '@visor/shared/chats/context-burden';
import type { BurdenPart } from '@visor/shared/chats/context-burden';
import { contextPercent, contextText } from '@visor/shared/chats/context-usage';
import type { AgentStatus, ConversationSnapshot } from '@visor/shared/chats/conversation';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import { usageAccountLabel } from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageShownAccount,
  ProviderUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import { formatTokens, usageStaleLabel, windowLabel } from '@visor/shared/models/usage-labels';
import type { ReactNode } from 'react';

import { answerQuery } from '../backend/useRead';
import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { Popup } from '../pickers/Popup';
import { useChat } from '../screen/store';
import { contextColor, usageColor } from '../status-line/conversation-parts';

const WIDTH = 72;
const LABEL = 16;
const BAR = 18;

type SectionProps = { title: string; children: ReactNode };

const Section = ({ title, children }: SectionProps) => (
  <box flexDirection="column" paddingTop={1} flexShrink={0}>
    <text fg={useHex().blue}>{title}</text>
    {children}
  </box>
);

const label = (text: string) =>
  (text.length > LABEL ? `${text.slice(0, LABEL - 1)}…` : text).padEnd(LABEL);

type MeterProps = { name: string; percent: number; value: string; color: string; note?: string };

const Meter = ({ name, percent, value, color, note }: MeterProps) => {
  const hex = useHex();
  const filled = Math.round((Math.min(100, percent) / 100) * BAR);

  return (
    <text wrapMode="none">
      <span fg={hex.text}>{label(name)} </span>
      <span fg={color}>{'━'.repeat(filled)}</span>
      <span fg={hex.border}>{'━'.repeat(BAR - filled)}</span>
      <span fg={color}>{` ${value.padStart(4)}`}</span>
      <span fg={hex.muted}>{note ? `  ${note}` : ''}</span>
    </text>
  );
};

type PartProps = { part: BurdenPart; total: number };

const Part = ({ part, total }: PartProps) => {
  const hex = useHex();
  const { palette } = currentTheme(useThemeStore((state) => state.appearance));
  const tone = BURDEN_TONES[part.label];

  return (
    <text wrapMode="none">
      <span fg={tone ? palette[tone] : hex.muted}>{icons.circleFilled}</span>
      <span fg={hex.secondary}>{` ${part.label.padEnd(LABEL - 1)}`}</span>
      <span fg={hex.muted}>
        {`${formatTokens(part.tokens)} · ${Math.round((part.tokens / total) * 100)}%`}
      </span>
    </text>
  );
};

const Context = ({ chat, context }: { chat: string; context: AgentStatus['context'] }) => {
  const hex = useHex();
  const { chats } = useApp();
  const percent = contextPercent(context);

  const { data } = useQuery({
    ...answerQuery(chats, {
      path: `${ticketPath(chat)}/context-burden`,
      schema: ContextBurdenSchema,
    }),
    staleTime: 10_000,
  });

  const size = context.window ? ` of ${formatTokens(context.window)}` : '';

  return (
    <Section title="Context">
      {percent === null || context.tokens === null ? (
        <text fg={hex.muted}>{context.reason ?? 'Not known yet.'}</text>
      ) : (
        <Meter
          name="Used"
          percent={percent}
          value={contextText(context)}
          color={contextColor(hex, percent)}
          note={`${formatTokens(context.tokens)}${size} tokens`}
        />
      )}
      {data && data.tokens > 0
        ? data.parts.map((part) => <Part key={part.label} part={part} total={data.tokens} />)
        : null}
    </Section>
  );
};

type LimitProps = { limit: ProviderUsageShownAccount['limits'][number] };

const Limit = ({ limit }: LimitProps) => {
  const hex = useHex();
  const { percentage, resetText, amountLabel } = limit;

  return (
    <Meter
      name={windowLabel(limit.label)}
      percent={percentage ?? 0}
      value={percentage === null ? 'n/a' : `${Math.round(percentage)}%`}
      color={percentage === null ? hex.muted : usageColor(hex, percentage)}
      note={[resetText, amountLabel].filter(Boolean).join(' · ')}
    />
  );
};

const Limits = ({ usage }: { usage?: ProviderUsageSnapshot }) => {
  const hex = useHex();
  const limits = usage?.account?.limits ?? [];

  const missing =
    usage?.state === 'loading' ? 'Reading the limits...' : 'This account reports no limits.';

  return (
    <Section title={usage?.providerId ? usageAccountLabel(usage.providerId) : 'Limits'}>
      {!limits.length && <text fg={hex.muted}>{missing}</text>}
      {limits.map((limit, index) => (
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Limits keep their order, and their labels can repeat.
        <Limit key={`${limit.label} ${index}`} limit={limit} />
      ))}
      {usage?.stale && limits.length > 0 && (
        <text fg={hex.warn} wrapMode="word">
          {`${usageStaleLabel(usage.observedAt)}.`}
        </text>
      )}
    </Section>
  );
};

export const UsagePanel = ({ snapshot }: { snapshot: ConversationSnapshot }) => {
  const { ticket, agent } = snapshot;
  const open = useChat((state) => state.open);

  usePaneKeys('overlay', (event) => {
    if (['escape', 'q', 'return'].includes(keyName(event))) open(undefined);

    return true;
  });

  return (
    <Popup title="Usage" about={agent.model.name} width={WIDTH}>
      <Context chat={ticket.key} context={agent.context} />
      <Limits usage={agent.providerUsage} />
    </Popup>
  );
};
