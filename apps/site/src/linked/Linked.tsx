import './linked.css';

import { useRef } from 'react';

import { DotCanvas } from '../dither/DotCanvas';
import { Caption } from '../motion/Caption';
import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { Section } from '../section/Section';
import { linkedDots } from './linked-dots';
import { LINKED_LOOP, LINKED_REST, linkedAt, PAGES, TASK, TYPE_AT } from './linked-timeline';
import type { Page } from './linked-timeline';

const NAMES: Record<Page, { name: string; detail: string }> = {
  ticket: { name: 'TEST-436', detail: 'the ticket' },
  chat: { name: 'the chat', detail: 'where it gets done' },
  'pull request': { name: '#135', detail: 'the pull request' },
};

export const Linked = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), LINKED_LOOP, LINKED_REST);
  const linked = linkedAt(t);

  return (
    <Section
      ref={ref}
      id="linked"
      name="linked"
      words="a chat holds on to its jira ticket and its github pull request, and to the chats it works with. open any one of them, and the others are right there."
    >
      <div className="panel">
        <div className="panel-head">
          <p className="part-ask">
            <TypedLine text={TASK} elapsed={t - TYPE_AT} />
          </p>
        </div>
        <DotCanvas className="linked-dots" scene={linkedDots(linked, t)}>
          <ul className="linked-pages">
            {PAGES.map((page) => {
              const shown = page === 'ticket' || linked.opened[page] > 0;

              return (
                <li
                  key={page}
                  className={shown ? 'shown' : ''}
                  aria-current={page === linked.on ? 'page' : undefined}
                >
                  <b>{NAMES[page].name}</b>
                  <span>{NAMES[page].detail}</span>
                </li>
              );
            })}
          </ul>
        </DotCanvas>
        <Caption mark={NAMES[linked.on].name}>{linked.told}</Caption>
      </div>
    </Section>
  );
};
