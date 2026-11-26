import { GREETINGS } from '@visor/shared/greeting';
import { useState } from 'react';

const SENTINEL_CHANCE = 1 - GREETINGS.thresholds.sentinel;

// A different friendly prompt each time a composer appears, like a greeting.
const NEW_CHAT = [
  'What are you working on today?',
  'What’s on your mind?',
  'Where should we start?',
  'What should we build?',
  'What you got cooking?',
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
  'Ask anything...',
  'What do you need?',
  'What are we tackling?',
  'What are we looking into?',
  'Drop a link, ticket, or idea...',
  'What needs fixing?',
  'Think something through...',
  'Point me at something.',
];

const NEW_CHAT_MORNING = ['First thing on the list?'];

const NEW_CHAT_LATE_NIGHT = ['One last thing?', 'Late-night rabbit hole?'];

const NEW_CHAT_SENTINEL = [
  'There will be cake later.',
  'Try not to break anything.',
  'I’ll be watching closely.',
  'I promise to behave.',
  'For science.',
  'Direct the core...',
];

const NEW_PROJECT_CHAT = [
  'What should change in {project}?',
  'What’s next for {project}?',
  'Anything in {project} need a look?',
  'Back in {project}?',
  'What’s up in {project}?',
  'What’s broken in {project}?',
  'What are we building in {project}?',
  'What are we shipping in {project}?',
  'What needs fixing in {project}?',
  'Where are we digging into {project}?',
  'Take a look at {project}...',
];

const NEW_PROJECT_CHAT_SENTINEL = [
  'What broke in {project} this time?',
  'What’s misbehaving in {project}?',
  'Anything on fire in {project}?',
  'Let’s see what {project} did now.',
];

const REPLY = [
  'Reply to Visor...',
  'What’s next?',
  'Anything else?',
  'Ask a follow-up...',
  'Tell Visor what you think...',
  'Go on...',
  'Say more...',
  'Keep going...',
  'Steer or follow up...',
  'Add more context...',
  'Anything to tweak?',
  'What should change?',
];

const REPLY_SENTINEL = [
  'Interesting. Go on...',
  'Noted. What’s next?',
  'If you insist...',
  'Bold choice. Go on...',
  'Proceed.',
];

const timeAwareNewChat = (hour: number) => {
  const { earlyMorning, afternoon, lateNight } = GREETINGS.hours;

  if (hour >= lateNight || hour < earlyMorning) return NEW_CHAT_LATE_NIGHT;

  return hour < afternoon ? NEW_CHAT_MORNING : [];
};

const pick = (options: readonly string[]) =>
  options[Math.floor(Math.random() * options.length)] ?? '';

const pickWithSentinel = (everyday: readonly string[], sentinel: readonly string[]) =>
  Math.random() < SENTINEL_CHANCE ? pick(sentinel) : pick(everyday);

export const useNewChatPlaceholder = (project?: string) => {
  const [placeholder] = useState(() => {
    if (project) {
      return pickWithSentinel(NEW_PROJECT_CHAT, NEW_PROJECT_CHAT_SENTINEL).replace(
        '{project}',
        project,
      );
    }

    return pickWithSentinel(
      [...NEW_CHAT, ...timeAwareNewChat(new Date().getHours())],
      NEW_CHAT_SENTINEL,
    );
  });

  return placeholder;
};

export const useReplyPlaceholder = () => useState(() => pickWithSentinel(REPLY, REPLY_SENTINEL))[0];
