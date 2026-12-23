export const EVENT_PROMPT = {
  ask: 'Help me with this event from my {calendar} calendar:',
  notes: 2000,
} as const;

type EventPromptParts = {
  calendar: string;
  title: string;
  when?: string;
  location?: string;
  notes?: string;
};

/** What a new chat about someone else's calendar event starts with. */
export const eventPrompt = ({ calendar, title, when, location, notes }: EventPromptParts) =>
  [
    EVENT_PROMPT.ask.replace('{calendar}', () => calendar),
    '',
    title,
    ...[when, location, notes && Array.from(notes).slice(0, EVENT_PROMPT.notes).join('')].filter(
      Boolean,
    ),
  ].join('\n');
