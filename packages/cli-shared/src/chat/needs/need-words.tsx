import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { needsOwner } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { isRemote } from '@visor/shared/needs-you/listed-needs';
import type { Need } from '@visor/shared/needs-you/listed-needs';
import { needMark, NEEDS_YOU_TONES } from '@visor/shared/needs-you/needs-you';
import type {
  NeedMark as Mark,
  NeedsYouItem,
  NeedsYouTone,
} from '@visor/shared/needs-you/needs-you';
import { linkedWords, statusLine, waitingWords } from '@visor/shared/needs-you/needs-you-words';
import { snoozeTimeLabel } from '@visor/shared/notifications/snooze-options';

const TONES: Record<NeedsYouTone, CliColor> = {
  attention: 'warn',
  accent: 'primary',
  danger: 'error',
  info: 'info',
};

const MARKS: Record<Mark, string> = {
  github: icons.github,
  jira: icons.jira,
  google: icons.google,
  home: icons.home,
  calendar: icons.calendar,
  todo: icons.checklist,
  model: icons.robot,
  server: icons.terminal,
};

export const NeedMark = ({ mark }: { mark: Mark }) => (
  <span fg={useHex().muted}>{MARKS[mark]}</span>
);

export const NeedTitle = ({ need }: { need: NeedsYouItem }) => {
  const hex = useHex();

  return (
    <>
      <span fg={hex[TONES[NEEDS_YOU_TONES[need.state]]]}>{need.action}</span>
      {` ${need.title}`}
    </>
  );
};

export const markOf = (need: NeedsYouItem) => <NeedMark mark={needMark(need)} />;

const chatWords = (ticket: Ticket) => {
  if (ticket.snoozedUntil) return snoozeTimeLabel(new Date(ticket.snoozedUntil));

  return needsOwner(ticket) ? waitingWords(ticket) : statusLine(ticket);
};

const wordsOf = (need: Need) => {
  if (need.kind === 'item') {
    return isRemote(need.item) ? linkedWords(need.item) : chatWords(need.item);
  }

  const { instance, detail, label, reason } = need.need;
  const isNamed = detail !== undefined || reason.includes(label);

  return [instance?.name, isNamed ? undefined : label, reason].filter(Boolean).join(' · ');
};

export const needWords = (need: Need) => wordsOf(need).replaceAll(/\s+/g, ' ');
