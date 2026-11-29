import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';

export const AUTOSAVE_MODES = ['off', 'delay', 'leave'] as const;

export type AutosaveMode = (typeof AUTOSAVE_MODES)[number];

export type LanguageSetting = {
  width?: number;
  tabs?: boolean;
  wrap?: boolean;
  format?: boolean;
};

export type LanguageSettings = Readonly<Record<string, LanguageSetting>>;

export type EditorSettings = {
  wordWrap: boolean;
  relativeNumbers: boolean;
  indentGuides: boolean;
  breadcrumbs: boolean;
  symbolMap: boolean;
  inApp: boolean;
  formatOnSave: boolean;
  autosave: AutosaveMode;
  inlayHints: boolean;
  copilot: boolean;
  languages: LanguageSettings;
  languagesSeen: string[];
};

const MAX_WIDTH = 16;

export const IndentWidthSchema = z.int().check(z.minimum(1), z.maximum(MAX_WIDTH));

const LanguageSettingSchema = z.object({
  width: z.optional(IndentWidthSchema),
  tabs: z.optional(z.boolean()),
  wrap: z.optional(z.boolean()),
  format: z.optional(z.boolean()),
});

export const editorSettings = persistedStore<EditorSettings>({
  key: 'visor:editor:settings',
  defaults: {
    wordWrap: false,
    relativeNumbers: false,
    indentGuides: true,
    breadcrumbs: true,
    symbolMap: false,
    inApp: false,
    formatOnSave: true,
    autosave: 'off',
    inlayHints: false,
    copilot: true,
    languages: {},
    languagesSeen: [],
  },
  schema: z.partial(
    z.object({
      wordWrap: z.boolean(),
      relativeNumbers: z.boolean(),
      indentGuides: z.boolean(),
      breadcrumbs: z.boolean(),
      symbolMap: z.boolean(),
      inApp: z.boolean(),
      formatOnSave: z.boolean(),
      autosave: z.enum(AUTOSAVE_MODES),
      inlayHints: z.boolean(),
      copilot: z.boolean(),
      languages: z.record(z.string(), LanguageSettingSchema),
      languagesSeen: z.array(z.string()),
    }),
  ),
});
