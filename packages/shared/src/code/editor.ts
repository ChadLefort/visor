import * as z from 'zod/mini';

import { isWebOrigin } from '../wire';

type EditorInfo = {
  id: string;
  name: string;
  /** How it opens things, when that isn't plain from its name. */
  description?: string;
  /** Opens a remote project over SSH, so Settings asks for each origin's host. */
  remote: boolean;
  /** What it needs before a remote project opens. */
  remoteNeeds?: string;
  /** Settings asks for each remote origin's Herdr machine too. */
  machine?: boolean;
};

export const EDITORS = [
  {
    id: 'system',
    name: 'System default',
    description: 'Projects open in Finder. Files use their default app.',
    remote: false,
  },
  {
    id: 'vscode',
    name: 'VS Code',
    remote: true,
    remoteNeeds: 'Requires VS Code’s Remote - SSH extension.',
  },
  { id: 'zed', name: 'Zed', remote: true },
  { id: 'herdr', name: 'Neovim', remote: true, machine: true },
] as const satisfies readonly EditorInfo[];

export const EditorIdSchema = z.literal(EDITORS.map((editor) => editor.id));

export type EditorId = z.infer<typeof EditorIdSchema>;

export const editorInfo = (id: EditorId): EditorInfo =>
  EDITORS.find((editor) => editor.id === id) ?? EDITORS[0];

export const InstalledEditorsSchema = z.array(EditorIdSchema).check(z.maxLength(EDITORS.length));

const EditorHostSchema = z.strictObject({
  origin: z.string().check(z.refine(isWebOrigin)),
  // Ports, keys and proxies belong in OpenSSH config, not a shell command or URL password.
  ssh: z
    .string()
    .check(
      z.maxLength(253),
      z.regex(/^(?:[A-Za-z0-9_][A-Za-z0-9_.-]*@)?[A-Za-z0-9_][A-Za-z0-9_.-]*$/),
    ),
  herdrMachine: z.optional(
    z.string().check(
      z.minLength(1),
      z.maxLength(100),
      z.refine((value) => value.trim() === value && !value.startsWith('-')),
      z.refine((value) => !/\p{Cc}/u.test(value)),
    ),
  ),
});

export type EditorHost = z.infer<typeof EditorHostSchema>;

const uniqueOrigins = (hosts: readonly EditorHost[]) =>
  new Set(hosts.map((host) => host.origin)).size === hosts.length;

export const EditorPreferencesSchema = z.strictObject({
  editor: EditorIdSchema,
  hosts: z.array(EditorHostSchema).check(z.maxLength(100), z.refine(uniqueOrigins)),
});

export type EditorPreferences = z.infer<typeof EditorPreferencesSchema>;

export const DEFAULT_EDITOR_PREFERENCES: EditorPreferences = { editor: 'system', hosts: [] };

export type EditorSelection = { folder: string; path?: string; line?: number };

export const EditorLineSchema = z.int().check(z.gt(0), z.lte(10_000_000));

const AbsolutePathSchema = z.string().check(
  z.minLength(2),
  z.maxLength(8192),
  z.startsWith('/'),
  z.refine((value) => !/[\p{Cc}\\]/u.test(value)),
  z.refine((value) => !value.split('/').some((part) => part === '..' || part === '.')),
);

// A file is inside the project, and a line is in a file.
const fileInProject = ({
  project,
  file,
  line,
}: {
  project: string;
  file?: string;
  line?: number;
}) =>
  (file === undefined || file.startsWith(`${project}/`)) &&
  (line === undefined || file !== undefined);

export const EditorTargetSchema = z
  .strictObject({
    project: AbsolutePathSchema.check(z.refine((value) => !value.endsWith('/'))),
    file: z.optional(AbsolutePathSchema),
    line: z.optional(EditorLineSchema),
  })
  .check(z.refine(fileInProject));

export type EditorTarget = z.infer<typeof EditorTargetSchema>;

export type EditorBridge = {
  home: string;
  origins: readonly string[];
  preferences: () => Promise<EditorPreferences>;
  installed: () => Promise<EditorId[]>;
  save: (preferences: EditorPreferences) => Promise<EditorPreferences>;
  open: (selection: EditorSelection) => Promise<void>;
};

declare global {
  interface Window {
    visorEditor?: EditorBridge;
  }
}
