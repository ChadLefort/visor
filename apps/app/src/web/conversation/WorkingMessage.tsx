import { WORKING_SHIMMER } from '@visor/shared/appearance/working-shimmer';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import './assets/messages.css';
import './assets/working-message.css';

type Working = NonNullable<ConversationSnapshot['responseActivity']>;

const useElapsed = (since?: string) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!since) return;

    const timer = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(timer);
  }, [since]);

  return since ? Math.max(0, Math.floor((now - Date.parse(since)) / 1000)) : undefined;
};

const elapsedText = (seconds: number) =>
  seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;

// Waiting for the model and its thinking read the same here, so the label doesn't jump between
// them; the backend's debug log tells them apart.
const workingLabel = (activity: Working) => (activity.retryAt ? 'retrying' : 'thinking');

type WorkingMessageProps = {
  activity: Working;
  assistant?: { name: string; avatar: ReactNode };
};

// Before any answer shows, so a slow model, like one reading a long uncached history, still shows
// the turn is under way.
export const WorkingMessage = ({ activity, assistant }: WorkingMessageProps) => {
  const elapsed = useElapsed(activity.since);
  const label = workingLabel(activity);

  return (
    <div className="message message-assistant message-partial" role="status">
      <span className="message-avatar agent-avatar">{assistant?.avatar ?? <MascotMark />}</span>
      <div className="message-body">
        <div className="message-heading">
          <strong>{assistant?.name ?? 'Visor'}</strong>
          <span className="working-label">
            {label}
            {!activity.retryAt && (
              <span className="working-shimmer" aria-hidden="true" key={label}>
                {Array.from(label).map((letter, index) => (
                  <span
                    key={`${index}-${letter}`}
                    style={{ animationDelay: `${index * WORKING_SHIMMER.staggerMs}ms` }}
                  >
                    {letter}
                  </span>
                ))}
              </span>
            )}
          </span>
          <span className="streaming-dot" />
          {/* Counting up every second, it'd be read out every second. */}
          {elapsed !== undefined && <span aria-hidden="true">{elapsedText(elapsed)}</span>}
        </div>
      </div>
    </div>
  );
};
