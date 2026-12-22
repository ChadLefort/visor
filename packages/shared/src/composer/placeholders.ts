import { clampRoll, GREETINGS, pickAt, timeSlot } from '../home/greeting';
import type { TimeSlot } from '../home/greeting';

type PlaceholderLines = { everyday: readonly string[]; mascot: readonly string[] };

export const PLACEHOLDERS = {
  newChat: {
    everyday: [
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
    ],
    mascot: [
      'There will be cake later.',
      'For science.',
      'Direct the core...',
      'Ready for testing...',
    ],
  },
  newChatAt: {
    earlyMorning: ['First thing on the list?'],
    morning: ['First thing on the list?'],
    afternoon: [],
    evening: [],
    lateNight: ['One last thing?', 'Late-night rabbit hole?'],
  },
  newProjectChat: {
    everyday: [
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
    ],
    mascot: [
      'What broke in {project} this time?',
      'What’s misbehaving in {project}?',
      'Anything on fire in {project}?',
      'Let’s see what {project} did now.',
    ],
  },
  reply: {
    everyday: [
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
    ],
    mascot: ['Noted. What’s next?', 'Proceed.', 'Ready for the next step...'],
  },
} as const satisfies {
  newChat: PlaceholderLines;
  newChatAt: Record<TimeSlot, readonly string[]>;
  newProjectChat: PlaceholderLines;
  reply: PlaceholderLines;
};

const pickLine = ({ everyday, mascot }: PlaceholderLines, roll: number) => {
  const r = clampRoll(roll);
  const gate = GREETINGS.thresholds.mascot;

  return (r < gate ? pickAt(everyday, r / gate) : pickAt(mascot, (r - gate) / (1 - gate))) ?? '';
};

type NewChatPlaceholderInput = { hour: number; project?: string | null; roll?: number };

export const newChatPlaceholder = ({
  hour,
  project,
  roll = Math.random(),
}: NewChatPlaceholderInput) => {
  if (project) {
    return pickLine(PLACEHOLDERS.newProjectChat, roll).replace('{project}', () => project);
  }

  const { everyday, mascot } = PLACEHOLDERS.newChat;

  return pickLine(
    { everyday: [...everyday, ...PLACEHOLDERS.newChatAt[timeSlot(hour)]], mascot },
    roll,
  );
};

export const replyPlaceholder = (roll = Math.random()) => pickLine(PLACEHOLDERS.reply, roll);
