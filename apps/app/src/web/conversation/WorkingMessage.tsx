import type { ConversationSnapshot } from '@visor/shared/conversation';
import { usePacingPet } from '@visor/ui/pets/useWorkingPet';
import { WorkingPet } from '@visor/ui/pets/WorkingPet';
import { SentinelMark } from '@visor/ui/SentinelMark';
import { useEffect, useState } from 'react';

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

// Before any answer shows, so a slow model, like one reading a long uncached history, still shows
// the turn is under way.
type WorkingMessageProps = {
  activity: Working;
  /** The model's provider, whose pet paces over the heading when the owner has pets on. */
  provider?: string;
};

export const WorkingMessage = ({ activity, provider }: WorkingMessageProps) => {
  const elapsed = useElapsed(activity.since);
  const label = workingLabel(activity);
  const pet = usePacingPet(provider);

  return (
    <div className="message message-assistant message-partial" role="status">
      <span className="message-avatar agent-avatar">
        <SentinelMark />
      </span>
      <div className="message-body">
        <div className="message-heading working-heading">
          <strong>Visor</strong>
          {/* The label under it already says what's happening, so the pet is only to look at. */}
          {pet && (
            <span className="working-pacer">
              <WorkingPet pet={pet} label="" />
            </span>
          )}
          <span className="working-label">
            {label}
            {!activity.retryAt && (
              <span className="working-shimmer" aria-hidden="true" key={label}>
                {Array.from(label).map((letter, index) => (
                  <span key={`${index}-${letter}`} style={{ animationDelay: `${index * 60}ms` }}>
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
