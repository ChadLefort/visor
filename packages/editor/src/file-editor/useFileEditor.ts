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
import { fileAccess } from './file-edits';
import { seedOf } from './file-syntax';
import { landEdits } from './hand-over';
import {
  attachSession,
  createFileSession,
  moveToLine,
  overwriteFile,
  reloadFile,
  saveFile,
  setSessionReadOnly,
  setSessionTheme,
  setSessionVim,
  watchSession,
} from './session';
import type { FileSession, TextFile } from './session';

type Options = {
  directory: string;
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
const useHeadMoves = (session: FileSession, directory: string, path: string) => {
  const { data: status } = useQuery({
    ...codeTabsTreeOptions(directory),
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

const useFileSession = ({ directory, file, colors, line, theme, vim, readOnly }: Options) => {
  const client = useQueryClient();
  const { agent, navigation, surface } = useEditorHost();

  const [session] = useState(() =>
    createFileSession({
      folder: directory,
      file,
      ...(colors ? { seed: seedOf(colors) } : {}),
      line,
      theme,
      vim,
      readOnly,
      agent: agent(client, directory),
      ...(surface ? { native: surface.comments } : {}),
      navigation,
      files: fileAccess(client, directory, (saved) => {
        noteOwnWrite(draftKey(directory, saved.path), saved);
        client.setQueryData(codeFileOptions(directory, saved.path).queryKey, saved);
        void client.invalidateQueries({ queryKey: codeTreeOptions(directory).queryKey });
      }),
      refreshTree: () => client.query({ ...codeTreeOptions(directory), staleTime: 0 }),
    }),
  );

  useEffect(() => moveToLine(session, line), [session, line]);
  useEffect(() => setSessionTheme(session, theme), [session, theme]);
  useEffect(() => setSessionVim(session, vim), [session, vim]);
  useEffect(() => setSessionReadOnly(session, readOnly), [session, readOnly]);
  useEffect(() => followFile(session, file), [session, file]);
  useHeadMoves(session, directory, file.path);
  useFileChanges(session, directory, file.path);

  return session;
};

const useAttachedSession = (
  session: FileSession,
  { directory, file, autoFocus, onCursor }: Options,
) => {
  const client = useQueryClient();
  const host = useRef<HTMLDivElement>(null);

  const reportCursor = useEffectEvent((at: number) => onCursor?.(at));
  const fileKey = codeFileOptions(directory, file.path).queryKey;

  const onSaved = useEffectEvent((saved: TextFile) => {
    // A read that began before the save would otherwise land after it, and look like a change.
    void client.cancelQueries({ queryKey: fileKey });
    client.setQueryData(fileKey, saved);
    // Anything written just after the save would otherwise look like it's still what's there.
    void client.invalidateQueries({ queryKey: fileKey });
    void client.invalidateQueries({ queryKey: codeTreeOptions(directory).queryKey });
  });

  useLayoutEffect(() => {
    if (!host.current) return;

    const detach = attachSession(session, host.current, {
      onCursor: (at) => reportCursor(at),
      onSaved: (saved) => onSaved(saved),
    });

    if (autoFocus) session.view?.focus();

    landEdits(session);

    const stopLooking = lookBackOnOpen(session);

    return () => {
      stopLooking();
      detach();
    };
    // oxlint-disable-next-line react/exhaustive-deps -- Keyed by file, so anything else here only changes by remounting.
  }, [session]);

  return host;
};

export const useFileEditor = (options: Options) => {
  const { directory, file } = options;
  const client = useQueryClient();
  const session = useFileSession(options);

  const status = useSyncExternalStore(
    (listener) => watchSession(session, listener),
    () => session.status,
  );

  const host = useAttachedSession(session, options);

  const reload = async () => {
    try {
      const latest = await client.query({
        ...codeFileOptions(directory, file.path),
        staleTime: 0,
      });

      if ('text' in latest) reloadFile(session, latest);

      session.view?.focus();
    } catch (error) {
      session.publish({ error: errorText(error) });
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
