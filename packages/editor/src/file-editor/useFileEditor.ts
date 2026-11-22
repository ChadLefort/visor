import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import type { CodeHighlight } from '@visor/shared/code/highlight';
import { errorText } from '@visor/ui/api';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { refreshHead } from '../git/markers';
import { useEditorHost } from '../host';
import { codeFileOptions, codeTabsTreeOptions, codeTreeOptions } from '../queries';
import { followFile, lookBackOnOpen, startCompare } from '../review/actions';
import { noteOwnWrite } from '../review/baselines';
import { useFileChanges } from '../review/useFileChanges';
import { draftKey } from './drafts';
import { seedOf } from './file-syntax';
import {
  attachSession,
  createFileSession,
  moveToLine,
  overwriteFile,
  reloadFile,
  saveFile,
  setSessionTheme,
  setSessionVim,
  watchSession,
} from './session';
import type { FileSession, TextFile } from './session';

type Options = {
  folder: string;
  file: TextFile;
  colors?: CodeHighlight;
  line?: number;
  theme: SyntaxTheme;
  vim: boolean;
  readOnly: boolean;
  autoFocus?: boolean;
  onCursor?: (line: number) => void;
};

// A commit moves HEAD without touching the file, which only the tree's Git status shows. This reads
// the listing the tabs already check every so often, without asking for it again.
const useHeadMoves = (session: FileSession, folder: string, path: string) => {
  const { data: status } = useQuery({
    ...codeTabsTreeOptions(folder),
    enabled: false,
    select: ({ files }) => files.find((file) => file.path === path)?.status,
  });

  const seen = useRef(status);

  useEffect(() => {
    if (seen.current === status) return;

    seen.current = status;
    refreshHead(session.view);
  }, [session, status]);
};

const useFileSession = ({ folder, file, colors, line, theme, vim, readOnly }: Options) => {
  const client = useQueryClient();
  const { agent, navigation, nativeComments } = useEditorHost();

  const [session] = useState(() =>
    createFileSession({
      folder,
      file,
      ...(colors ? { seed: seedOf(colors) } : {}),
      line,
      theme,
      vim,
      readOnly,
      agent: agent(client, folder),
      ...(nativeComments ? { native: nativeComments } : {}),
      navigation,
      files: {
        read: (path) => client.fetchQuery({ ...codeFileOptions(folder, path), staleTime: 0 }),
        saved: (saved) => {
          noteOwnWrite(draftKey(folder, saved.path), saved);
          client.setQueryData(codeFileOptions(folder, saved.path).queryKey, saved);
          void client.invalidateQueries({ queryKey: codeTreeOptions(folder).queryKey });
        },
      },
      refreshTree: () => client.fetchQuery({ ...codeTreeOptions(folder), staleTime: 0 }),
    }),
  );

  useEffect(() => moveToLine(session, line), [session, line]);
  useEffect(() => setSessionTheme(session, theme), [session, theme]);
  useEffect(() => setSessionVim(session, vim), [session, vim]);
  useEffect(() => followFile(session, file), [session, file]);
  useHeadMoves(session, folder, file.path);
  useFileChanges(session, folder, file.path);

  return session;
};

const useAttachedSession = (
  session: FileSession,
  { folder, file, autoFocus, onCursor }: Options,
) => {
  const client = useQueryClient();
  const host = useRef<HTMLDivElement>(null);

  const reportCursor = useEffectEvent((at: number) => onCursor?.(at));
  const fileKey = codeFileOptions(folder, file.path).queryKey;

  const onSaved = useEffectEvent((saved: TextFile) => {
    // A read that began before the save would otherwise land after it, and look like a change.
    void client.cancelQueries({ queryKey: fileKey });
    client.setQueryData(fileKey, saved);
    // Anything written just after the save would otherwise look like it's still what's there.
    void client.invalidateQueries({ queryKey: fileKey });
    void client.invalidateQueries({ queryKey: codeTreeOptions(folder).queryKey });
  });

  useLayoutEffect(() => {
    if (!host.current) return;

    const detach = attachSession(session, host.current, {
      onCursor: (at) => reportCursor(at),
      onSaved: (saved) => onSaved(saved),
    });

    if (autoFocus) session.view?.focus();

    const stopLooking = lookBackOnOpen(session);

    return () => {
      stopLooking();
      detach();
    };
    // oxlint-disable-next-line react/exhaustive-deps -- Keyed by file, so anything else here only changes by remounting.
  }, [session]);

  return host;
};

/** The session behind the in-app editor, attached to `host` for as long as this file is open. */
export const useFileEditor = (options: Options) => {
  const { folder, file } = options;
  const client = useQueryClient();
  const session = useFileSession(options);

  const status = useSyncExternalStore(
    (listener) => watchSession(session, listener),
    () => session.status,
  );

  const host = useAttachedSession(session, options);

  // A conflict means what's cached is behind, so this asks the disk rather than trusting it.
  const reload = async () => {
    try {
      const latest = await client.fetchQuery({
        ...codeFileOptions(folder, file.path),
        staleTime: 0,
      });

      if ('text' in latest) reloadFile(session, latest);

      session.view?.focus();
    } catch (failure) {
      session.publish({ error: errorText(failure) });
    }
  };

  return {
    host,
    session,
    status,
    // The status line's buttons go once they've done their job, so focus goes back for Vim's keys.
    save: () => {
      void saveFile(session);
      session.view?.focus();
    },
    overwrite: () => {
      void overwriteFile(session);
      session.view?.focus();
    },
    reload,
    compare: () => {
      void startCompare(session);
      session.view?.focus();
    },
  };
};
