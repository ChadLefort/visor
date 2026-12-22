import { useHex } from '@visor/cli-shared/theme/colors';
import { MAX_FILE_MENTIONS } from '@visor/shared/code/file-mentions';
import { mentionedFiles } from '@visor/shared/composer/mention-options';
import { mentionQuery, replaceMentionQuery } from '@visor/shared/composer/mention-query';
import { useState } from 'react';

import { isShell } from '../composer/shell-mode';
import { useChat } from '../screen/store';
import { commandSuggestions, mentionSuggestions } from './suggestions';
import type { Suggestion, SuggestionSources } from './suggestions';
import { useFileMatches } from './useFileMatches';

type Placed = { content: string; cursor: number };

type SuggestMenuOptions = {
  draftKey: string;
  text: string;
  cursor: number;
  typing: boolean;
  sources: SuggestionSources;
  place: (next: Placed) => void;
};

const useOffered = ({
  draftKey,
  text,
  cursor,
  typing,
  sources: { commands, mentions, folder },
}: Omit<SuggestMenuOptions, 'place'>) => {
  const hex = useHex();
  const attached = useChat((state) => mentionedFiles(text, state.files[draftKey] ?? []).length);
  const [after, setAfter] = useState<Placed>();
  const mentioning = typing && mentions !== undefined && !isShell(text);
  const stepping = after?.content === text && after.cursor === cursor;
  const step = stepping ? { from: cursor, to: cursor, query: '' } : undefined;
  const mention = mentioning ? (mentionQuery(text, cursor) ?? step) : undefined;
  const searching = !stepping && attached < MAX_FILE_MENTIONS;

  const found = useFileMatches(folder, searching ? mention?.query : undefined);

  const slash = commandSuggestions(commands, text);

  const offered =
    slash.length || !mention || !mentions
      ? slash
      : mentionSuggestions({ text, mention, sources: mentions, files: found.files, hex });

  return { offered, found, mention, setAfter };
};

export const useSuggestMenu = (options: SuggestMenuOptions) => {
  const { draftKey, text, cursor, sources, place } = options;
  const attach = useChat((state) => state.attach);
  const [menu, setMenu] = useState({ text: '', selected: 0, closed: false });
  const { offered, found, mention, setAfter } = useOffered(options);
  const current = menu.text === text ? menu : { text, selected: 0, closed: false };
  const items = current.closed ? [] : offered;
  const selected = Math.min(current.selected, Math.max(0, items.length - 1));

  const pick = ({ pick: picked }: Suggestion) => {
    if ('text' in picked) return place({ content: picked.text, cursor: picked.text.length });

    if ('run' in picked) {
      place({ content: '', cursor: 0 });

      return picked.run();
    }

    const { insert, file, startsAgent } = picked;

    if (file && found.isOld) return;

    const next = replaceMentionQuery(text, mention ?? { from: cursor, to: cursor }, insert);

    place(next);
    setAfter(startsAgent ? next : undefined);

    if (next.content === text) setMenu({ text, selected, closed: true });

    if (file && sources.folder) attach(draftKey, { folder: sources.folder, path: file });
  };

  const onKey = (key: string) => {
    const item = items[selected];

    const picks = key === 'return' || key === 'tab';

    if (!item) return picks && found.searching && !current.closed;

    const move = (by: number) => {
      const next = Math.min(items.length - 1, Math.max(0, selected + by));

      setMenu({ text, selected: next, closed: false });
    };

    if (key === 'down' || key === 'ctrl+n') move(1);
    else if (key === 'up') move(-1);
    else if (key === 'escape') setMenu({ text, selected, closed: true });
    else if (picks) pick(item);
    else return false;

    return true;
  };

  return { items, selected, pick, onKey };
};
