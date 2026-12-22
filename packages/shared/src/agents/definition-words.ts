import type { SubagentDirectoryKind, SubagentFile } from './subagent-files';

export type DefinitionWords = {
  broken: string;
  readable: string;
  placeholder: string;
  renameNote: string;
  scopes: Record<SubagentFile['scope'], string>;
  directoryLabels: Record<SubagentFile['scope'], Record<SubagentDirectoryKind, string>>;
};

export const DEFINITION_WORDS = {
  subagent: {
    broken: "No subagent from this directory loads until it's fixed.",
    readable: 'Visor can read this definition.',
    placeholder: "Front matter between --- lines, then the subagent's prompt.",
    renameNote: 'Conversations mention it by this name.',
    scopes: { global: 'Subagent for all projects', project: 'Project subagent' },
    directoryLabels: {
      global: { visor: 'Profile directory', pi: 'Agents directory' },
      project: { visor: '.visor/agents', pi: '.pi/agents' },
    },
  },
  council: {
    broken: "Conversations can't start it until it's fixed.",
    readable: 'Visor can read this council.',
    placeholder: 'Front matter with a bestOfN block between --- lines, then the shared task.',
    renameNote: 'Conversations mention it as @council: and this name.',
    scopes: { global: 'Council for all projects', project: 'Project council' },
    directoryLabels: {
      global: { visor: 'Profile directory', pi: 'Pi prompts' },
      project: { visor: '.visor/councils', pi: '.pi/prompts' },
    },
  },
} satisfies Record<string, DefinitionWords>;

export const DEFINITION_CHECK = { checking: 'Checking the front matter…', waitMs: 300 } as const;

export const DEFINITION_STANDING = {
  off: "It's turned off, so conversations aren't offered it.",
  replaced: 'A {name} in a directory above this one wins, so conversations get that one.',
  replaces: 'It replaces the {name} from a directory below this one.',
  project: "Saving changes the file in your checkout. New worktrees get it once it's committed.",
} as const;
