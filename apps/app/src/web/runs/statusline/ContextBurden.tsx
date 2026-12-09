import { useQuery } from '@tanstack/react-query';
import { BURDEN_TONES } from '@visor/shared/chats/context-burden';
import type { BurdenPart } from '@visor/shared/chats/context-burden';
import { formatTokens } from '@visor/shared/models/usage-labels';
import { call } from '@visor/ui/api';
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, Disclosure, DisclosurePanel, Heading } from 'react-aria-components';

import { conversation, keyed } from '~/web/data/conversations';

const tone = (label: string) => {
  const key = BURDEN_TONES[label];

  return key && `var(--${key})`;
};

const SHOWN = 8;

const contextBurdenKey = (ticketKey: string) => ['context-burden', ticketKey] as const;

const share = (tokens: number, total: number) => `${Math.round((tokens / total) * 100)}%`;

const Part: FC<{ part: BurdenPart; total: number }> = ({ part, total }) => {
  const [all, setAll] = useState(false);
  const rest = part.items.slice(SHOWN);
  const restTokens = rest.reduce((sum, item) => sum + item.tokens, 0);

  return (
    <Disclosure className="burden-part">
      <Heading level={4} className="burden-heading">
        <Button slot="trigger" className="burden-toggle">
          <ChevronRight size={14} aria-hidden="true" className="burden-chevron" />
          <span className="burden-swatch" style={{ background: tone(part.label) }} />
          <span className="burden-label">{part.label}</span>
          <span className="burden-tokens">
            {formatTokens(part.tokens)} · {share(part.tokens, total)}
          </span>
        </Button>
      </Heading>
      <DisclosurePanel>
        <ul className="burden-items" data-all={all || undefined}>
          {(all ? part.items : part.items.slice(0, SHOWN)).map((item) => (
            <li key={item.label}>
              <span className="burden-label">{item.label}</span>
              <span className="burden-tokens">{formatTokens(item.tokens)}</span>
            </li>
          ))}
        </ul>
        {rest.length > 0 && (
          <Button className="burden-more" onPress={() => setAll(!all)}>
            <span className="burden-label">{all ? 'Show fewer' : `${rest.length} more`}</span>
            {!all && <span className="burden-tokens">{formatTokens(restTokens)}</span>}
          </Button>
        )}
      </DisclosurePanel>
    </Disclosure>
  );
};

export const ContextBurdenList: FC<{ ticketKey: string }> = ({ ticketKey }) => {
  const burden = useQuery({
    queryKey: contextBurdenKey(ticketKey),
    queryFn: ({ signal }) =>
      call(conversation['context-burden'].$get(keyed(ticketKey), { init: { signal } })),
    staleTime: 10_000,
  });

  if (burden.isPending) return <p className="status-muted">Measuring what’s in it…</p>;

  if (!burden.data?.tokens) return null;

  const { parts, tokens } = burden.data;

  return (
    <section className="burden" aria-label="What’s using the context">
      <span className="burden-bar" aria-hidden="true">
        {parts.map((part) => (
          <span
            key={part.label}
            style={{ width: share(part.tokens, tokens), background: tone(part.label) }}
          />
        ))}
      </span>
      {parts.map((part) => (
        <Part key={part.label} part={part} total={tokens} />
      ))}
    </section>
  );
};
