import { useState } from 'react';

// A different friendly prompt each time a composer appears, like a greeting.
const NEW_CHAT = [
  'What are you working on today?',
  'What’s on your mind?',
  'Where should we start?',
  'What are we figuring out today?',
  'What should we build?',
  'What you got cooking today?',
  'Ready to lock in?',
  'What’s up?',
  'What’s the plan?',
  'Where were we?',
  'What’s the move?',
  'Need a hand?',
  'What are we shipping?',
  'Talk to me.',
  'Let’s hear it.',
  'What’s bugging you?',
  'Anything on deck?',
  'Let’s ship.',
];

const NEW_PROJECT_CHAT = [
  'What are we working on in {project}?',
  'What should change in {project}?',
  'What’s next for {project}?',
  'Anything in {project} need a look?',
  'Back in {project}?',
  'What’s up in {project}?',
  'What’s broken in {project}?',
];

const REPLY = [
  'Reply to Visor...',
  'What’s next?',
  'Anything else?',
  'Ask a follow-up...',
  'Tell Visor what you think...',
  'Ready to lock in?',
  'Go on...',
  'Say more...',
  'Keep going...',
];

const pick = (options: string[]) => options[Math.floor(Math.random() * options.length)] ?? '';

export const useNewChatPlaceholder = (project?: string) => {
  const [placeholder] = useState(() =>
    project ? pick(NEW_PROJECT_CHAT).replace('{project}', project) : pick(NEW_CHAT),
  );

  return placeholder;
};

export const useReplyPlaceholder = () => useState(() => pick(REPLY))[0];
