import { EditorPreferencesSchema, EditorTargetSchema } from '@visor/shared/code/editor';
import type { EditorId, EditorPreferences, EditorTarget } from '@visor/shared/code/editor';
import * as z from 'zod';

import { desktopEditorDelivery } from './editor-preload';
import type { DesktopBridgeTokens } from './interaction-preload';

type EditorHostOptions = {
  home: string;
  origins: () => readonly string[];
  tokens: DesktopBridgeTokens;
  isOwnedView: () => boolean;
  execute: (script: string) => void;
  preferences: () => EditorPreferences;
  installed: () => Promise<EditorId[]>;
  save: (preferences: EditorPreferences) => Promise<void>;
  open: (origin: string, target: EditorTarget) => Promise<void>;
};

type EditorHostState = { saving: Promise<void>; opening: boolean };

type EditorDelivery = (result: { value?: EditorPreferences | EditorId[]; error?: string }) => void;

const EditorDetailSchema = z.object({
  payload: z.object({
    origin: z.string(),
    client: z.string().regex(/^[a-f0-9-]{36}$/),
    id: z.int().positive(),
    value: z.unknown().optional(),
  }),
  token: z.unknown().optional(),
  kind: z.unknown().optional(),
});

const editorRequest = (detail: unknown, options: EditorHostOptions) => {
  const parsed = EditorDetailSchema.safeParse(detail);

  if (!parsed.success) return;

  const { payload, token, kind } = parsed.data;

  if (!['editor-get', 'editor-list', 'editor-save', 'editor-open'].includes(String(kind))) return;

  const home = payload.origin === options.home && token === options.tokens.home;

  const away =
    payload.origin !== options.home &&
    options.origins().includes(payload.origin) &&
    token === options.tokens.switching;

  if (home || away) return { kind, payload };
};

type EditorRequest = NonNullable<ReturnType<typeof editorRequest>>;

const handleEditorRequest = async (
  options: EditorHostOptions,
  state: EditorHostState,
  { kind, payload: { origin, value } }: EditorRequest,
  deliver: EditorDelivery,
) => {
  switch (kind) {
    case 'editor-list':
      deliver({ value: await options.installed() });

      return;
    case 'editor-get':
      await state.saving.catch(() => {});
      deliver({ value: options.preferences() });

      return;
    case 'editor-save': {
      if (origin !== options.home) {
        throw new Error('Change editor settings from this computer’s own Visor.');
      }

      const parsed = z.safeParse(EditorPreferencesSchema, value);

      if (!parsed.success) throw new Error('Choose an editor and valid SSH host mappings.');

      state.saving = state.saving.catch(() => {}).then(() => options.save(parsed.data));
      await state.saving;
      deliver({ value: options.preferences() });

      return;
    }
    case 'editor-open':
      if (!z.validate(EditorTargetSchema, value)) {
        throw new Error('Choose a project and a file inside it.');
      }

      if (state.opening) throw new Error('An editor is already opening. Wait and try again.');

      state.opening = true;

      try {
        await state.saving.catch(() => {});

        if (!options.isOwnedView()) return;

        await options.open(origin, value);
        deliver({});
      } finally {
        state.opening = false;
      }
  }
};

export const createEditorHost = (options: EditorHostOptions) => {
  const state = { saving: Promise.resolve(), opening: false };

  return (detail: unknown) => {
    const request = options.isOwnedView() ? editorRequest(detail, options) : undefined;

    if (!request) return;

    const { origin, client, id } = request.payload;

    const deliver: EditorDelivery = (result) => {
      if (options.isOwnedView()) {
        options.execute(desktopEditorDelivery(origin, { client, id, ...result }));
      }
    };

    void handleEditorRequest(options, state, request, deliver).catch((error: unknown) =>
      deliver({
        error:
          error instanceof Error
            ? error.message
            : 'Could not open the editor. Check Settings → Editor and try again.',
      }),
    );
  };
};
