import type { TerminalChatQueued as Queued } from '@visor/shared/terminal/terminal-chat';
import { Clock3 } from 'lucide-react';
import type { FC } from 'react';

import { pendingText } from '~/web/conversation/pending-text';

export const TerminalChatQueued: FC<{ queued: Queued[]; name: string }> = ({ queued, name }) => (
  <section className="pending-messages" aria-label={`Messages waiting for ${name}`}>
    <div className="pending-header">
      <p className="pending-caption">
        <Clock3 size={15} />
        Queued until {name} takes {queued.length === 1 ? 'it' : 'them'}
      </p>
    </div>
    <ul>
      {queued.map((message) => (
        <li key={message.id} className="pending-message">
          <span className="pending-message-text">{pendingText(message)}</span>
        </li>
      ))}
    </ul>
  </section>
);
