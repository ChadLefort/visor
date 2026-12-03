import { GREETINGS, timeSlot } from '@visor/shared/home/greeting';
import { useState } from 'react';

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

const NEW_CHAT_MASCOT = [
  'There will be cake later.',
  'For science.',
  'Direct the core...',
  'Ready for testing...',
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

const NEW_PROJECT_CHAT_MASCOT = [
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

const REPLY_MASCOT = ['Noted. What’s next?', 'Proceed.', 'Ready for the next step...'];

const timeAwareNewChat = (hour: number) => {
  const slot = timeSlot(hour);

  if (slot === 'lateNight') return NEW_CHAT_LATE_NIGHT;

  return slot === 'earlyMorning' || slot === 'morning' ? NEW_CHAT_MORNING : [];
};

const pick = (options: readonly string[]) =>
  options[Math.floor(Math.random() * options.length)] ?? '';

const pickWithMascot = (everyday: readonly string[], mascot: readonly string[]) =>
  Math.random() >= GREETINGS.thresholds.mascot ? pick(mascot) : pick(everyday);

export const useNewChatPlaceholder = (project?: string) => {
  const [placeholder] = useState(() => {
    if (project) {
      return pickWithMascot(NEW_PROJECT_CHAT, NEW_PROJECT_CHAT_MASCOT).replace(
        '{project}',
        project,
      );
    }

    return pickWithMascot(
      [...NEW_CHAT, ...timeAwareNewChat(new Date().getHours())],
      NEW_CHAT_MASCOT,
    );
  });

  return placeholder;
};

export const useReplyPlaceholder = () => useState(() => pickWithMascot(REPLY, REPLY_MASCOT))[0];
