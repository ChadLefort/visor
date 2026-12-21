import * as z from 'zod/mini';

export const EDITOR_SETTINGS_KEY = 'visor:editor:settings';

export const AUTOSAVE_MODES = ['off', 'delay', 'leave'] as const;

export type AutosaveMode = (typeof AUTOSAVE_MODES)[number];

export const AUTOSAVE_LABELS: Record<AutosaveMode, string> = {
  off: 'Off',
  delay: 'After a second',
  leave: 'On leaving a file or window',
};

export const MAX_INDENT_WIDTH = 16;

export const USUAL_LANGUAGES = [
  'CSS',
  'Go',
  'HTML',
  'JSON',
  'Markdown',
  'Python',
  'TSX',
  'TypeScript',
] as const;

export const IndentWidthSchema = z.int().check(z.minimum(1), z.maximum(MAX_INDENT_WIDTH));

export const LanguageSettingSchema = z.object({
  width: z.optional(IndentWidthSchema),
  tabs: z.optional(z.boolean()),
  wrap: z.optional(z.boolean()),
  format: z.optional(z.boolean()),
});

export type LanguageSetting = z.infer<typeof LanguageSettingSchema>;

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

export const DEFAULT_EDITOR_SETTINGS: EditorSettings = {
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
};

const SHARED_EDITOR_SETTINGS = {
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
};

/**
 * The editor settings the server keeps, the same on every device. The languages a device has opened
 * stay on that device, since opening a file mustn't save settings.
 */
export const SharedEditorSettingsSchema = z.partial(z.object(SHARED_EDITOR_SETTINGS));

export type SharedEditorSettings = z.infer<typeof SharedEditorSettingsSchema>;

export const EditorSettingsPatchSchema = z.partial(
  z.object({ ...SHARED_EDITOR_SETTINGS, languagesSeen: z.array(z.string()) }),
);
