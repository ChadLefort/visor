import { useMutation, useQueryClient } from '@tanstack/react-query';
import { feedbackMessage } from '@visor/editor/comments/feedback';
import { pickMessage } from '@visor/shared/browser/browser-pick';
import type { RestoredMessage } from '@visor/shared/chats/conversation';
import type { HandOffInput } from '@visor/shared/chats/hand-offs';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { CodeComment } from '@visor/shared/code/comments';
import { assertFitsMessage } from '@visor/shared/code/feedback';
import { conversationDirectory, FileMentionsSchema } from '@visor/shared/code/file-mentions';
import type { FileMention } from '@visor/shared/code/file-mentions';
import { mentionedFiles } from '@visor/shared/composer/mention-options';
import type { MessageMentions } from '@visor/shared/composer/mentions';
import { quotedMessage } from '@visor/shared/composer/quote';
import { UploadedFileSchema, withFiles } from '@visor/shared/composer/uploads';
import type { UploadedFile } from '@visor/shared/composer/uploads';
import { ImageAttachmentsSchema, MAX_IMAGES } from '@visor/shared/images/attachments';
import type { ImageAttachment } from '@visor/shared/images/attachments';
import type { AgentSettings } from '@visor/shared/models/model-options';
import { call } from '@visor/ui/api';
import { latest, persistedStore } from '@visor/ui/state/persisted';
import { useEffect, useRef } from 'react';
import type { RefObject, SetStateAction } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { useAuthenticated } from '~/web/auth/queries';
import { composePick } from '~/web/browser/compose';
import { pendingPicks, removePick } from '~/web/browser/picks';
import type { PendingPick } from '~/web/browser/picks';
import { conversation, keyed } from '~/web/data/conversations';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { markFeedbackSent, waitingFeedback } from '~/web/shared/review/waiting-feedback';

import { useMessageQuote } from '../QuoteContext';
import { useShellDraft } from '../shell-commands';
import { EMPTY, useLiveDraft } from './live-drafts';
import type { Draft } from './live-drafts';
import { STASH_KEY } from './stash-key';

export type Message = {
  content: string;
  requestId: string;
  images: ImageAttachment[];
  files?: UploadedFile[];
  fileMentions?: FileMention[];
  picks?: PendingPick[];
  snippets?: CodeComment[];
  review?: { note: string; comments: CodeComment[] };
  agent?: AgentSettings;
  handOff?: HandOffInput;
  mentions?: MessageMentions;
  draft?: Draft;
};

const StashSchema = z.object({
  content: z.string(),
  images: ImageAttachmentsSchema,
  files: z.array(UploadedFileSchema),
  fileMentions: FileMentionsSchema,
});

const joined = (first: Draft, second: Draft): Draft => ({
  content: [first.content, second.content].filter(Boolean).join('\n\n'),
  images: [...first.images, ...second.images],
  files: [...first.files, ...second.files],
  fileMentions: [...first.fileMentions, ...second.fileMentions],
});

const StashesSchema = z.object({ drafts: z.record(z.string(), StashSchema) });

// One parked draft per conversation, images and all, so IndexedDB rather than localStorage.
const stashes = persistedStore<z.infer<typeof StashesSchema>>({
  key: STASH_KEY,
  storage: 'indexeddb',
  defaults: { drafts: {} },
  schema: z.partial(StashesSchema),
});

const takeStash = (ticketKey: string) => {
  const { drafts } = latest(stashes);

  return {
    parked: Object.hasOwn(drafts, ticketKey) ? drafts[ticketKey] : undefined,
    others: Object.fromEntries(Object.entries(drafts).filter(([key]) => key !== ticketKey)),
  };
};

const withPicks = async ({
  content,
  images,
  files = [],
  picks = [],
  snippets = [],
  review,
}: Message) => {
  if (images.length + picks.length > MAX_IMAGES) {
    throw new Error(`Send up to ${MAX_IMAGES} images and picks at once.`);
  }

  return {
    content: [
      withFiles(
        feedbackMessage({
          typed: content,
          note: review?.note,
          comments: review?.comments,
          snippets,
        }),
        files,
      ),
      ...picks.map(({ pick }) => pickMessage(pick)),
    ]
      .filter(Boolean)
      .join('\n\n'),
    images: [
      ...images,
      ...(await Promise.all(picks.map(({ pick, marks }) => composePick(pick, marks)))),
    ],
  };
};

const prepareSubmission = async (message: Message, quoted?: string) => {
  const { content, images } = await withPicks(message);

  assertFitsMessage(content);

  return {
    message,
    quoted,
    body: {
      requestId: message.requestId,
      images,
      fileMentions: message.fileMentions,
      ...(message.agent ? { agent: message.agent } : {}),
      ...(message.handOff ? { handOff: message.handOff } : {}),
      ...(message.mentions ? { mentions: message.mentions } : {}),
      content: quoted ? quotedMessage(quoted, content) : content,
    },
  };
};

// What a report's Fix writes goes in front of the draft, which keeps what the owner had typed.
const useComposerWrites = (
  setContent: (next: SetStateAction<string>) => void,
  requestId: RefObject<string | undefined>,
) => {
  const onWrite = useMessageQuote()?.onWrite;

  useEffect(
    () =>
      onWrite?.((text) => {
        setContent((current) => [text, current].filter(Boolean).join('\n\n'));
        requestId.current = undefined;
      }),
    [onWrite, setContent, requestId],
  );
};

export const useComposerDraft = (ticket: Ticket, onSent?: () => void) => {
  const ticketKey = ticket.key;
  const directory = conversationDirectory(ticket);
  const summary = ticket.summary;
  const authenticated = useAuthenticated();
  const { draft, setDraft, shellMode, setShellMode } = useLiveDraft(ticketKey);
  const { content, images, files, fileMentions } = draft;

  const setField = <K extends keyof Draft>(key: K, next: SetStateAction<Draft[K]>) =>
    setDraft((current) => ({
      ...current,
      [key]: typeof next === 'function' ? next(current[key]) : next,
    }));

  const setContent = (next: SetStateAction<string>) => setField('content', next);

  const shell = useShellDraft(ticketKey, authenticated, (command) => {
    setContent((current) => (current === command ? '' : current));
    setShellMode(null);
  });

  const stashed = useStore(stashes, (state) => Object.hasOwn(state.drafts, ticketKey));
  const requestId = useRef<string | undefined>(undefined);
  const prepared = useRef<Awaited<ReturnType<typeof prepareSubmission>> | undefined>(undefined);
  const client = useQueryClient();
  const quote = useMessageQuote();

  useComposerWrites(setContent, requestId);

  const putBack = (sent: Draft) => setDraft((current) => joined(sent, current));

  const send = useMutation({
    retry: false,
    mutationFn: async (message: Message) => {
      // A lost typed response must keep its payload even when an independent voice send succeeds.
      const submission =
        message.requestId === requestId.current &&
        prepared.current?.message.requestId === message.requestId
          ? prepared.current
          : await prepareSubmission(message, quote?.quote);

      if (message.requestId === requestId.current) prepared.current = submission;

      await call(
        conversation.messages.$post({
          ...keyed(ticketKey),
          json: submission.body,
        }),
      );

      return submission;
    },
    // Only what this message carried is cleared, so a voice message or anything attached while
    // it sent stays in the draft.
    onSuccess: ({
      quoted,
      message: {
        requestId: sentId,
        images: sentImages,
        files: sentFiles = [],
        fileMentions: sentMentions = [],
        picks,
        snippets,
        review,
      },
    }) => {
      const carried = new Set<unknown>([...sentImages, ...sentFiles, ...sentMentions]);

      setDraft((current) => ({
        ...current,
        images: current.images.filter((image) => !carried.has(image)),
        files: current.files.filter((file) => !carried.has(file)),
        fileMentions: current.fileMentions.filter((file) => !carried.has(file)),
      }));

      if (quoted && quote?.quote === quoted) quote.clear();

      for (const pick of picks ?? []) removePick(ticketKey, pick.id);

      markFeedbackSent(directory, { key: ticketKey, summary }, { snippets, review });

      if (prepared.current?.message.requestId === sentId) prepared.current = undefined;

      if (requestId.current === sentId) requestId.current = undefined;

      onSent?.();
    },
    // Here rather than on the call, which a later send, like a voice note, replaces.
    onError: (_error, { draft }) => {
      if (draft) putBack(draft);
    },
    onSettled: () => {
      void refreshDashboard(client, { conversation: ticketKey, streamed: true });
    },
  });

  const unstash = () => {
    const { parked, others } = takeStash(ticketKey);

    if (!parked) return;

    stashes.setState({ drafts: others });
    setDraft((current) => joined(current, parked));
    requestId.current = undefined;
  };

  const deliver = (text: string, intent: Pick<Message, 'agent' | 'handOff' | 'mentions'> = {}) => {
    const picks = pendingPicks(ticketKey);
    const { snippets, review } = waitingFeedback(directory, ticketKey);
    const mentioned = mentionedFiles(text, fileMentions);
    const attached = images.length + files.length;

    if (
      (!text && !attached && !picks.length && !snippets.length && !review?.comments.length) ||
      send.isPending ||
      !authenticated
    ) {
      return;
    }

    if (!requestId.current) requestId.current = crypto.randomUUID();

    // The box empties as it sends, so anything typed meanwhile is a new draft; a failed send comes
    // back in front of it.
    setDraft(EMPTY);
    send.mutate(
      {
        content: text,
        requestId: requestId.current,
        images,
        files,
        fileMentions: mentioned,
        picks,
        snippets,
        review,
        ...intent,
        draft,
      },
      { onSuccess: unstash },
    );
  };

  const change =
    <K extends keyof Draft>(key: K) =>
    (next: SetStateAction<Draft[K]>) => {
      setField(key, next);
      requestId.current = undefined;
    };

  const changeContent = change('content');
  const changeImages = change('images');
  const changeFiles = change('files');
  const changeFileMentions = change('fileMentions');

  const stash = () => {
    const { parked, others } = takeStash(ticketKey);
    const empty = !content.trim() && !images.length && !files.length;

    if (!parked && empty) return;

    stashes.setState({
      drafts: empty ? others : { ...others, [ticketKey]: draft },
    });
    setDraft(parked ?? EMPTY);
    requestId.current = undefined;
  };

  const restore = (message: RestoredMessage) => {
    setDraft((current) =>
      joined(current, { ...EMPTY, content: message.content, images: message.images }),
    );
    requestId.current = undefined;
    quote?.focusComposer();
  };

  return {
    ...shell,
    shellMode,
    setShellMode,
    authenticated,
    stashed,
    stash,
    unstash,
    restore,
    putBack,
    content,
    images,
    files,
    fileMentions,
    send,
    deliver,
    changeContent,
    changeImages,
    changeFiles,
    changeFileMentions,
  };
};
