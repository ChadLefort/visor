import { useQuery } from '@tanstack/react-query';
import type { BurdenPart } from '@visor/shared/context-burden';
import { call } from '@visor/ui/api';
import { ChevronRight } from 'lucide-react';
import { type FC, useState } from 'react';
import { Button, Disclosure, DisclosurePanel, Heading } from 'react-aria-components';

import { conversation, keyed } from '@/web/data/conversations';

import { formatTokens } from '../session-usage-format';

// Each kind keeps its color in the bar and beside its name.
const TONES: Record<string, string> = {
  Instructions: 'var(--blue)',
  Tools: 'var(--purple)',
  Conversation: 'var(--teal)',
};

const SHOWN = 8;

const share = (tokens: number, total: number) => `${Math.round((tokens / total) * 100)}%`;

const Part: FC<{ part: BurdenPart; total: number }> = ({ part, total }) => {
  // The largest few, until the owner asks for every one.
  const [all, setAll] = useState(false);
  const rest = part.items.slice(SHOWN);
  const restTokens = rest.reduce((sum, item) => sum + item.tokens, 0);

  return (
    <Disclosure className="burden-part">
      <Heading level={4} className="burden-heading">
        <Button slot="trigger" className="burden-toggle">
          <ChevronRight size={14} aria-hidden="true" className="burden-chevron" />
          <span className="burden-swatch" style={{ background: TONES[part.label] }} />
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

/**
 * What's taking up the context, as Visor's token burden extension shows it: the instructions and each
 * of their sections, the tools offered, and the conversation, estimated as the status line is.
 */
export const ContextBurdenList: FC<{ ticketKey: string }> = ({ ticketKey }) => {
  const burden = useQuery({
    queryKey: ['context-burden', ticketKey],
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
            style={{ width: share(part.tokens, tokens), background: TONES[part.label] }}
          />
        ))}
      </span>
      {parts.map((part) => (
        <Part key={part.label} part={part} total={tokens} />
      ))}
    </section>
  );
};
